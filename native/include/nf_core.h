// NeuralFoil network inference, batched. Plain C interface so the same code builds natively
// (for tests) and as freestanding WebAssembly (for the browser).
//
// The network is the one in js/neuralfoil.js: an input layer, residual blocks of two layers each,
// and an output layer, with the activation sq(x) = (x + sqrt(1 + x^2)) / 2 between layers.
// Arithmetic is double precision with the same summation order as the JavaScript, so results
// match it to the last bit on any IEEE 754 platform that does not fuse multiply and add.
#ifndef NF_CORE_H
#define NF_CORE_H

#ifdef __cplusplus
extern "C" {
#endif

enum { NF_MAX_LAYERS = 16, NF_MAX_WIDTH = 128, NF_MAX_BATCH = 256 };

// Bump allocator over a fixed arena. Returns 16 byte aligned memory, or 0 when it is full.
void *nf_alloc(unsigned bytes);
// Frees everything nf_alloc handed out, including the loaded network.
void nf_reset(void);

// Load a network. shapes holds rows then columns for each layer; weights holds, for each layer,
// rows x columns float32 weights in row major order followed by rows biases. The layer count must
// be even (input layer, (count - 2) / 2 residual blocks, output layer) and consecutive shapes must
// chain. Returns 0 on success, a negative code when the shapes are unusable or memory runs out.
int nf_load(const int *shapes, int layers, const float *weights);

int nf_inputs(void);   // input width of the loaded network
int nf_outputs(void);  // output width of the loaded network

// Evaluate batch rows. in is batch x nf_inputs() doubles, row major; out receives
// batch x nf_outputs() doubles, row major. Returns 0, or a negative code. Batches larger than
// NF_MAX_BATCH are processed in chunks.
int nf_run(const double *in, double *out, int batch);

#ifdef __cplusplus
}
#endif
#endif
