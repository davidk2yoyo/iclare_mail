// SPDX-License-Identifier: Apache-2.0
// One bounded 16 kHz mono PCM stream per process. No user-supplied paths.
#include "whisper.h"
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <fcntl.h>
#include <io.h>
#include <memory>
#include <thread>
#include <vector>

int main(int argc, char **argv) {
    if (argc != 2 || (std::strcmp(argv[1], "es") && std::strcmp(argv[1], "en"))) return 2;
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
    constexpr int maxSamples = 16000 * 120;
    std::vector<short> pcm(maxSamples + 1);
    size_t n = std::fread(pcm.data(), sizeof(short), pcm.size(), stdin);
    if (std::ferror(stdin) || n > maxSamples || n < 2400) return 2;
    std::vector<float> samples(n);
    double energy = 0;
    for (size_t i = 0; i < n; ++i) {
        samples[i] = pcm[i] / 32768.f;
        energy += samples[i] * samples[i];
    }
    if (energy / n < 0.00000025) return 0;
    auto cfg = whisper_context_default_params();
    cfg.use_gpu = false;
    std::unique_ptr<whisper_context, decltype(&whisper_free)> ctx(
        whisper_init_from_file_with_params("ggml-base.bin", cfg), whisper_free);
    if (!ctx) return 3;
    auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.n_threads = std::clamp(std::thread::hardware_concurrency(), 1u, 6u);
    p.language = argv[1];
    p.no_context = true;
    p.no_timestamps = true;
    p.suppress_nst = true;
    p.print_progress = p.print_realtime = p.print_timestamps = p.print_special = false;
    p.temperature_inc = 0;
    p.greedy.best_of = 1;
    if (whisper_full(ctx.get(), p, samples.data(), static_cast<int>(n))) return 4;
    for (int i = 0; i < whisper_full_n_segments(ctx.get()); ++i)
        std::fputs(whisper_full_get_segment_text(ctx.get(), i), stdout);
    return 0;
}
