// Unit tests for nf_core. Self contained: a tiny check macro, no framework.
//
// The optimized kernel is compared bit for bit with a plain reference written the way
// js/neuralfoil.js is written (one sample at a time, bias first, then products in column order).
// The shipped NeuralFoil weights are read from js/nf-weights.js and checked against values printed by
// the JavaScript implementation.
#include "nf_core.h"

#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <random>
#include <sstream>
#include <string>
#include <vector>

static int g_fail = 0, g_pass = 0;
#define CHECK(cond, ...)                                              \
  do {                                                                \
    if (cond) { g_pass++; } else {                                    \
      g_fail++; std::printf("FAIL %s:%d: %s ", __FILE__, __LINE__, #cond); \
      std::printf(__VA_ARGS__); std::printf("\n");                    \
    }                                                                 \
  } while (0)

struct Net {
  std::vector<int> shapes;  // rows, cols per layer
  std::vector<float> w;     // per layer: rows x cols weights, then rows biases
  int layers() const { return static_cast<int>(shapes.size() / 2); }
  int nin() const { return shapes[1]; }
  int nout() const { return shapes[shapes.size() - 2]; }
};

// ---- Reference, mirroring js/neuralfoil.js line by line
static double ref_act(double x) { const double r = std::sqrt(1 + x * x); return x >= 0 ? 0.5 * (x + r) : 0.5 / (r - x); }
static std::vector<double> ref_lin(const Net &n, int layer, const std::vector<double> &x) {
  size_t off = 0;
  for (int i = 0; i < layer; i++) off += size_t(n.shapes[2 * i]) * n.shapes[2 * i + 1] + n.shapes[2 * i];
  const int r = n.shapes[2 * layer], c = n.shapes[2 * layer + 1];
  const float *W = n.w.data() + off, *B = W + size_t(r) * c;
  std::vector<double> y(r);
  for (int i = 0, k = 0; i < r; i++) { double s = B[i]; for (int j = 0; j < c; j++, k++) s += double(W[k]) * x[j]; y[i] = s; }
  return y;
}
static std::vector<double> ref_net(const Net &n, const std::vector<double> &x) {
  std::vector<double> h = ref_lin(n, 0, x);
  for (double &v : h) v = ref_act(v);
  for (int b = 1; b < n.layers() - 1; b += 2) {
    std::vector<double> t = h;
    if (b != 1) for (double &v : t) v = ref_act(v);
    std::vector<double> u = ref_lin(n, b, t);
    for (double &v : u) v = ref_act(v);
    const std::vector<double> y = ref_lin(n, b + 1, u);
    for (size_t i = 0; i < h.size(); i++) h[i] += y[i];
  }
  return ref_lin(n, n.layers() - 1, h);
}

static int load(const Net &n) { nf_reset(); return nf_load(n.shapes.data(), n.layers(), n.w.data()); }
static std::vector<double> run(const std::vector<double> &in, int batch, int nout) {
  std::vector<double> out(size_t(batch) * nout, -12345.0);
  const int rc = nf_run(in.data(), out.data(), batch);
  CHECK(rc == 0, "nf_run returned %d", rc);
  return out;
}
static bool same_bits(double a, double b) { uint64_t x, y; std::memcpy(&x, &a, 8); std::memcpy(&y, &b, 8); return x == y; }

static Net random_net(std::mt19937 &rng, int nin, int width, int hidden, int blocks, int nout, float scale) {
  Net n;
  auto add = [&](int r, int c) { n.shapes.push_back(r); n.shapes.push_back(c); };
  add(width, nin);
  for (int b = 0; b < blocks; b++) { add(hidden, width); add(width, hidden); }
  add(nout, width);
  std::normal_distribution<float> d(0.f, 1.f);
  for (int i = 0; i < n.layers(); i++) {
    const int r = n.shapes[2 * i], c = n.shapes[2 * i + 1];
    const float s = scale / std::sqrt(float(c));
    for (int k = 0; k < r * c + r; k++) n.w.push_back(d(rng) * s);
  }
  return n;
}

// ---- Tests
static void test_arena() {
  nf_reset();
  void *a = nf_alloc(1), *b = nf_alloc(17), *c = nf_alloc(0);
  CHECK(a && b && c, "small allocations succeed");
  CHECK(reinterpret_cast<uintptr_t>(a) % 16 == 0 && reinterpret_cast<uintptr_t>(b) % 16 == 0, "16 byte alignment");
  CHECK(static_cast<char *>(b) - static_cast<char *>(a) == 16, "1 byte rounds up to 16");
  CHECK(nf_alloc(0xFFFFFFF0u) == nullptr, "oversized request fails");
  CHECK(nf_alloc(0xFFFFFFFFu) == nullptr, "wrapping request fails");
  nf_reset();
  CHECK(nf_alloc(1) == a, "reset starts the arena again");
  nf_reset();
}

static void test_bad_shapes() {
  const float w[64] = {0};
  const int odd[] = {2, 2, 2, 2, 2, 2};
  CHECK(nf_load(odd, 3, w) == -1, "odd layer count");
  const int wide[] = {NF_MAX_WIDTH + 1, 2, 1, NF_MAX_WIDTH + 1};
  CHECK(nf_load(wide, 2, w) == -1, "too wide");
  const int chain[] = {3, 2, 1, 2};
  CHECK(nf_load(chain, 2, w) == -2, "layers do not chain");
  const int block[] = {3, 2, 4, 3, 2, 4, 1, 3};  // second block layer must return to width 3
  CHECK(nf_load(block, 4, w) == -2, "residual block changes width");
  CHECK(nf_load(nullptr, 2, w) == -1, "null shapes");
  CHECK(nf_inputs() == 0 && nf_outputs() == 0, "nothing loaded after a failure");
  double x = 0, y = 0;
  CHECK(nf_run(&x, &y, 1) == -1, "run without a network");
  const int ok[] = {1, 1, 1, 1};
  CHECK(nf_load(ok, 2, w) == 0, "minimal network loads");
  CHECK(nf_run(&x, &y, -1) == -2, "negative batch");
  CHECK(nf_run(nullptr, &y, 1) == -2, "null input");
  CHECK(nf_run(nullptr, nullptr, 0) == 0, "empty batch is fine");
}

// Two layers, one by one, and identity output: out = act(w x + b). Checks the activation against
// the textbook form, including the large negative range where the naive form cancels to zero.
static void test_activation() {
  Net n; n.shapes = {1, 1, 1, 1}; n.w = {2.0f, -0.5f, 1.0f, 0.0f};
  CHECK(load(n) == 0, "load");
  const double xs[] = {-1e8, -1e3, -3.5, -1, -1e-9, 0, 1e-9, 0.25, 1, 7, 1e3, 1e8};
  for (double x : xs) {
    const double z = 2.0 * x - 0.5, y = run({x}, 1, 1)[0];
    const long double zl = z, exact = zl < 0 ? 0.5L / (std::sqrt(1.0L + zl * zl) - zl) : 0.5L * (zl + std::sqrt(1.0L + zl * zl));
    CHECK(std::fabs(double((y - exact) / exact)) < 1e-15, "act(%g) = %.17g, expected %.17Lg", z, y, exact);
  }
  CHECK(run({0.25}, 1, 1)[0] == 0.5, "act(0) = 0.5 exactly");
}

// Hand computed residual network: width 1, one block. h = act(x); y = 3 * act(2h); out = h + y.
static void test_residual_by_hand() {
  Net n; n.shapes = {1, 1, 1, 1, 1, 1, 1, 1};
  n.w = {1, 0, 2, 0, 3, 0, 1, 0};
  CHECK(load(n) == 0, "load");
  for (double x : {-2.0, 0.0, 0.5, 4.0}) {
    const double h = ref_act(x), y = 3 * ref_act(2 * h), want = h + y, got = run({x}, 1, 1)[0];
    CHECK(same_bits(got, want), "x=%g got %.17g want %.17g", x, got, want);
  }
}

// Optimized kernel against the reference on random networks of many shapes and batch sizes.
static void test_against_reference() {
  std::mt19937 rng(20261231);
  struct Shape { int nin, width, hidden, blocks, nout; } shapes[] = {
    {26, 92, 92, 4, 6}, {1, 1, 1, 0, 1}, {5, 13, 7, 1, 3}, {26, 92, 92, 0, 6}, {9, 128, 128, 2, 128}, {3, 4, 9, 3, 5}, {17, 30, 31, 2, 7}};
  const int batches[] = {1, 2, 3, 4, 5, 50, 255, 256, 257, 600};
  for (const Shape &s : shapes) {
    const Net n = random_net(rng, s.nin, s.width, s.hidden, s.blocks, s.nout, 1.3f);
    CHECK(load(n) == 0, "load %dx%d", s.width, s.nin);
    CHECK(nf_inputs() == s.nin && nf_outputs() == s.nout, "widths");
    std::uniform_real_distribution<double> u(-3, 3);
    for (int B : batches) {
      std::vector<double> in(size_t(B) * s.nin);
      for (double &v : in) v = u(rng);
      const std::vector<double> out = run(in, B, s.nout);
      int bad = 0;
      for (int b = 0; b < B; b++) {
        const std::vector<double> want = ref_net(n, std::vector<double>(in.begin() + size_t(b) * s.nin, in.begin() + size_t(b + 1) * s.nin));
        for (int o = 0; o < s.nout; o++) bad += !same_bits(out[size_t(b) * s.nout + o], want[o]);
      }
      CHECK(bad == 0, "shape %d-%d-%d x%d batch %d: %d values differ from the reference", s.nin, s.width, s.nout, s.blocks, B, bad);
    }
  }
}

// A sample's result must not depend on its batch or its position in it (padding, chunking).
static void test_batch_independence() {
  std::mt19937 rng(7);
  const Net n = random_net(rng, 26, 92, 92, 4, 6, 1.0f);
  CHECK(load(n) == 0, "load");
  std::uniform_real_distribution<double> u(-2, 2);
  std::vector<double> in(300 * 26);
  for (double &v : in) v = u(rng);
  const std::vector<double> all = run(in, 300, 6);
  int bad = 0;
  for (int b : {0, 1, 3, 4, 255, 256, 299}) {
    const std::vector<double> one = run(std::vector<double>(in.begin() + b * 26, in.begin() + (b + 1) * 26), 1, 6);
    for (int o = 0; o < 6; o++) bad += !same_bits(one[o], all[b * 6 + o]);
  }
  CHECK(bad == 0, "%d values changed with batch position", bad);
}

// ---- The shipped NeuralFoil network, read from js/nf-weights.js
static bool read_shipped_net(Net &n) {
  std::ifstream f(NF_WEIGHTS_JS);
  if (!f) return false;
  std::stringstream ss; ss << f.rdbuf(); const std::string s = ss.str();
  const size_t a = s.find("shapes = ["), b = s.find("b64 = '");
  if (a == std::string::npos || b == std::string::npos) return false;
  for (size_t i = a + 9, e = s.find(";", a); i < e; i++)
    if (std::isdigit(static_cast<unsigned char>(s[i]))) { size_t used; n.shapes.push_back(std::stoi(s.substr(i), &used)); i += used - 1; }
  const size_t start = b + 7, end = s.find('\'', start);
  std::vector<uint8_t> raw;
  uint32_t acc = 0; int bits = 0;
  for (size_t i = start; i < end; i++) {
    const char c = s[i]; int v;
    if (c >= 'A' && c <= 'Z') v = c - 'A'; else if (c >= 'a' && c <= 'z') v = c - 'a' + 26; else if (c >= '0' && c <= '9') v = c - '0' + 52;
    else if (c == '+') v = 62; else if (c == '/') v = 63; else continue;
    acc = (acc << 6) | uint32_t(v); bits += 6;
    if (bits >= 8) { bits -= 8; raw.push_back(uint8_t(acc >> bits)); }
  }
  n.w.resize(raw.size() / 4);
  std::memcpy(n.w.data(), raw.data(), n.w.size() * 4);  // little endian float32, as in the browser
  size_t want = 0;
  for (int i = 0; i < n.layers(); i++) want += size_t(n.shapes[2 * i]) * n.shapes[2 * i + 1] + n.shapes[2 * i];
  return n.layers() == 10 && n.w.size() == want;
}

static void test_shipped_network() {
  Net n;
  CHECK(read_shipped_net(n), "read %s", NF_WEIGHTS_JS);
  if (!n.layers()) return;
  CHECK(load(n) == 0 && nf_inputs() == 26 && nf_outputs() == 6, "load the shipped network");
  // Inputs sin(1) .. sin(26) and outputs printed by net() in js/neuralfoil.js with toPrecision(17).
  const std::vector<double> x = {0.84147098480789650, 0.90929742682568171, 0.14112000805986721, -0.75680249530792820, -0.95892427466313845, -0.27941549819892586, 0.65698659871878906, 0.98935824662338179, 0.41211848524175659, -0.54402111088936977, -0.99999020655070348, -0.53657291800043494, 0.42016703682664092, 0.99060735569487035, 0.65028784015711683, -0.28790331666506530, -0.96139749187955681, -0.75098724677167616, 0.14987720966295234, 0.91294525072762767, 0.83665563853605607, -0.0088513092904038762, -0.84622040417517064, -0.90557836200662378, -0.13235175009777303, 0.76255845047960280};
  const double js[] = {-279.59756137333750, 10.174602564841340, 7.4000333663195015, -1.5517581748834068, 0.65362369514911223, 0.93625780992200824};
  const std::vector<double> y = run(x, 1, 6), r = ref_net(n, x);
  for (int o = 0; o < 6; o++) {
    CHECK(same_bits(y[o], js[o]), "output %d: %.17g, JavaScript gave %.17g", o, y[o], js[o]);
    CHECK(same_bits(y[o], r[o]), "output %d matches the reference", o);
  }
  // NACA 2412 at 4 degrees and Re 200000, assembled as aeroMany() does. The JavaScript gives
  // CL 0.7209035318264087, CD 0.011437801058868888, CM -0.060769338935719994. sin, cos, log and exp
  // come from this platform's libm here, so allow a few units in the last place.
  const double k[18] = {0.15522742907137169, 0.13749873212055283, 0.26844803050462945, 0.14989666473220634, 0.23213666466738520, 0.18380332077970124, 0.21079774082142402, 0.20913976061534029, -0.19220717862495301, -0.16757913575406025, -0.079652376413828385, -0.10915637166739324, -0.099523892901101599, -0.074753251809970750, -0.086473118573639859, -0.077693946544902623, 0.19235710529269195, 0.000025178180574719394};
  const double a = 4 * 3.141592653589793 / 180, c = std::cos(a), Re = 2e5;
  const double tail[9] = {50 * std::fmax(0, k[17]), 0, c, 1 - c * c, (std::log(Re) - 12.5) / 3.5, 0, 0, 1, 1};
  std::vector<double> in(52);
  for (int i = 0; i < 17; i++) in[i] = k[i];
  for (int i = 0; i < 8; i++) { in[26 + i] = -k[8 + i]; in[34 + i] = -k[i]; }
  in[42] = -k[16];
  for (int i = 0; i < 9; i++) in[17 + i] = in[43 + i] = tail[i];
  in[18] = std::sin(2 * a); in[44] = -in[18];
  const std::vector<double> p = run(in, 2, 6);
  const double cl = (p[1] - p[7]) / 4, cd = std::exp(((p[2] + p[8]) / 2 - 2) * 2), cm = (p[3] - p[9]) / 40;
  CHECK(std::fabs(cl / 0.7209035318264087 - 1) < 1e-12, "CL %.17g", cl);
  CHECK(std::fabs(cd / 0.011437801058868888 - 1) < 1e-12, "CD %.17g", cd);
  CHECK(std::fabs(cm / -0.060769338935719994 - 1) < 1e-12, "CM %.17g", cm);
}

int main() {
  test_arena();
  test_bad_shapes();
  test_activation();
  test_residual_by_hand();
  test_against_reference();
  test_batch_independence();
  test_shipped_network();
  std::printf("%s: %d checks passed, %d failed\n", g_fail ? "FAIL" : "PASS", g_pass, g_fail);
  return g_fail ? 1 : 0;
}
