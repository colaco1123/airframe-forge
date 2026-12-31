// Batched NeuralFoil inference. See nf_core.h for the interface.
//
// No C or C++ library is used, so this file builds as freestanding WebAssembly with nothing to
// import. All memory is static: a bump arena for the network and the caller's buffers, and fixed
// activation buffers sized for the largest supported layer and batch.
//
// Layout. Activations are stored feature major, act[feature * bp + sample], with the batch padded
// to a multiple of four (bp). Weights are converted to double once at load time and packed in
// blocks of four output rows, w[(row / 4) * cols * 4 + col * 4 + row % 4], with the row count
// padded to a multiple of four with zero rows.
//
// The dense kernel computes a 4 rows x 4 samples tile per pass with two-lane double vectors.
// Each lane is one output value, and it is accumulated exactly as js/neuralfoil.js does it:
// start from the bias, then add w[j] * x[j] for j = 0, 1, 2, ... in order, rounding after every
// multiply and every add. Vector lanes are independent, so this order is preserved, and with
// floating point contraction disabled (no fused multiply add) the result is bit for bit the
// JavaScript result.
#include "nf_core.h"

typedef double v2d __attribute__((vector_size(16)));

namespace {

constexpr unsigned kArenaBytes = 2u << 20;
constexpr int kActLen = NF_MAX_WIDTH * NF_MAX_BATCH;

alignas(16) unsigned char g_arena[kArenaBytes];
unsigned g_used = 0;

struct Layer {
  int rows, cols, rows4;  // rows4: rows rounded up to a multiple of four
  const double *w;        // packed, rows4 * cols
  const double *b;        // rows4
};
Layer g_layers[NF_MAX_LAYERS];
int g_count = 0;

alignas(16) double g_x[kActLen];  // transposed input
alignas(16) double g_h[kActLen];  // residual stream
alignas(16) double g_t[kActLen];  // activated copy of the residual stream
alignas(16) double g_u[kActLen];  // inside a block
alignas(16) double g_y[kActLen];  // block output, then network output

inline v2d splat(double v) { return v2d{v, v}; }

// The NeuralFoil activation, (x + sqrt(1 + x^2)) / 2, written in the cancellation free form for
// negative x. Same expression as sq() in js/neuralfoil.js.
inline double act(double x) {
  const double r = __builtin_sqrt(1.0 + x * x);
  return x >= 0 ? 0.5 * (x + r) : 0.5 / (r - x);
}

void act_inplace(double *v, int n) {
  for (int i = 0; i < n; i++) v[i] = act(v[i]);
}
void act_copy(const double *src, double *dst, int n) {
  for (int i = 0; i < n; i++) dst[i] = act(src[i]);
}

// y (rows4 x bp) = W x + b, with x (cols x bp). bp is a multiple of 4.
void dense(const Layer &L, const double *x, double *y, int bp) {
  const int c = L.cols;
  for (int ib = 0; ib < L.rows4; ib += 4) {
    const double *wb = L.w + ib * c;
    const v2d b0 = splat(L.b[ib]), b1 = splat(L.b[ib + 1]), b2 = splat(L.b[ib + 2]), b3 = splat(L.b[ib + 3]);
    for (int s = 0; s < bp; s += 4) {
      v2d a00 = b0, a01 = b0, a10 = b1, a11 = b1, a20 = b2, a21 = b2, a30 = b3, a31 = b3;
      const double *xp = x + s, *w = wb;
      for (int j = 0; j < c; j++, xp += bp, w += 4) {
        const v2d x0 = *reinterpret_cast<const v2d *>(xp), x1 = *reinterpret_cast<const v2d *>(xp + 2);
        const v2d w0 = splat(w[0]), w1 = splat(w[1]), w2 = splat(w[2]), w3 = splat(w[3]);
        a00 = a00 + w0 * x0; a01 = a01 + w0 * x1;
        a10 = a10 + w1 * x0; a11 = a11 + w1 * x1;
        a20 = a20 + w2 * x0; a21 = a21 + w2 * x1;
        a30 = a30 + w3 * x0; a31 = a31 + w3 * x1;
      }
      double *yp = y + ib * bp + s;
      *reinterpret_cast<v2d *>(yp) = a00; *reinterpret_cast<v2d *>(yp + 2) = a01; yp += bp;
      *reinterpret_cast<v2d *>(yp) = a10; *reinterpret_cast<v2d *>(yp + 2) = a11; yp += bp;
      *reinterpret_cast<v2d *>(yp) = a20; *reinterpret_cast<v2d *>(yp + 2) = a21; yp += bp;
      *reinterpret_cast<v2d *>(yp) = a30; *reinterpret_cast<v2d *>(yp + 2) = a31;
    }
  }
}

int run_chunk(const double *in, double *out, int n) {
  const Layer &first = g_layers[0], &last = g_layers[g_count - 1];
  const int bp = (n + 3) & ~3, nin = first.cols, nout = last.rows, width = first.rows;
  // Transpose the input to feature major, zero filling the padded samples.
  for (int j = 0; j < nin; j++) {
    double *row = g_x + j * bp;
    for (int s = 0; s < n; s++) row[s] = in[s * nin + j];
    for (int s = n; s < bp; s++) row[s] = 0.0;
  }
  dense(first, g_x, g_h, bp);
  act_inplace(g_h, width * bp);
  for (int k = 1; k < g_count - 1; k += 2) {  // residual blocks: layers k and k + 1
    const double *src = g_h;
    if (k > 1) { act_copy(g_h, g_t, width * bp); src = g_t; }
    dense(g_layers[k], src, g_u, bp);
    act_inplace(g_u, g_layers[k].rows * bp);
    dense(g_layers[k + 1], g_u, g_y, bp);
    for (int i = 0; i < width * bp; i++) g_h[i] = g_h[i] + g_y[i];
  }
  dense(last, g_h, g_y, bp);
  for (int s = 0; s < n; s++)
    for (int o = 0; o < nout; o++) out[s * nout + o] = g_y[o * bp + s];
  return 0;
}

}  // namespace

extern "C" {

void *nf_alloc(unsigned bytes) {
  const unsigned need = (bytes + 15u) & ~15u;
  if (need < bytes || need > kArenaBytes - g_used) return 0;
  void *p = g_arena + g_used;
  g_used += need;
  return p;
}

void nf_reset(void) {
  g_used = 0;
  g_count = 0;
}

int nf_load(const int *shapes, int layers, const float *weights) {
  g_count = 0;
  if (!shapes || !weights || layers < 2 || layers > NF_MAX_LAYERS || layers % 2) return -1;
  for (int i = 0; i < layers; i++) {
    const int r = shapes[2 * i], c = shapes[2 * i + 1];
    if (r < 1 || c < 1 || r > NF_MAX_WIDTH || c > NF_MAX_WIDTH) return -1;
  }
  // Consecutive layers must chain, and every residual block must return to the stream width.
  const int width = shapes[0];
  for (int i = 1; i < layers; i++)
    if (shapes[2 * i + 1] != shapes[2 * (i - 1)]) return -2;
  for (int i = 2; i < layers - 1; i += 2)
    if (shapes[2 * i] != width) return -2;
  const float *src = weights;
  for (int i = 0; i < layers; i++) {
    const int r = shapes[2 * i], c = shapes[2 * i + 1], r4 = (r + 3) & ~3;
    double *w = static_cast<double *>(nf_alloc(sizeof(double) * r4 * c));
    double *b = static_cast<double *>(nf_alloc(sizeof(double) * r4));
    if (!w || !b) return -3;
    for (int row = 0; row < r4; row++) {
      for (int col = 0; col < c; col++)
        w[(row >> 2) * c * 4 + col * 4 + (row & 3)] = row < r ? static_cast<double>(src[row * c + col]) : 0.0;
      b[row] = row < r ? static_cast<double>(src[r * c + row]) : 0.0;
    }
    g_layers[i] = Layer{r, c, r4, w, b};
    src += r * c + r;
  }
  g_count = layers;
  return 0;
}

int nf_inputs(void) { return g_count ? g_layers[0].cols : 0; }
int nf_outputs(void) { return g_count ? g_layers[g_count - 1].rows : 0; }

int nf_run(const double *in, double *out, int batch) {
  if (!g_count) return -1;
  if (batch < 0 || (batch && (!in || !out))) return -2;
  const int nin = nf_inputs(), nout = nf_outputs();
  for (int done = 0; done < batch; done += NF_MAX_BATCH) {
    const int n = batch - done < NF_MAX_BATCH ? batch - done : NF_MAX_BATCH;
    run_chunk(in + done * nin, out + done * nout, n);
  }
  return 0;
}

}  // extern "C"
