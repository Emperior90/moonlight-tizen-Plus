#pragma once
// Host stand-in for <emscripten.h> for the C tests of moonlight-common-c (tests/native/*_test.c), whose Limelog()
// writes through emscripten_log() when no listener takes its lines. The C++ stubs in tests/native/stubs need a C++
// compiler, so the C tests use this one. A test can read how many lines went to the console and the format of the last
// one (each file that includes this header has its own count). EM_ASM_DOUBLE has the shape of the macro of Emscripten
// 1.39 (the code block is one macro argument, so a comma outside parentheses splits it here too), for the part of
// Platform.c that only the WebAssembly build compiles (__EMSCRIPTEN__, see tests/native/thread_clock_test.c and the
// syntax check of tests/native/run.sh); a test answers its calls through em_asm_double_hook.
#define EM_LOG_CONSOLE 1
static int emscripten_log_calls = 0;
static const char* emscripten_log_last_format = 0;
static inline void emscripten_log(int flags, const char* format, ...) {
  (void)flags;
  emscripten_log_calls++;
  emscripten_log_last_format = format;
}
#include <stdarg.h>
#define _EM_ASM_PREP_ARGS(...) , ##__VA_ARGS__
static double (*em_asm_double_hook)(const char* code, va_list args) = 0;
static inline double emscripten_asm_const_double(const char* code, ...) {
  double result = 0;
  if (em_asm_double_hook != 0) {
    va_list args;
    va_start(args, code);
    result = em_asm_double_hook(code, args);
    va_end(args);
  }
  return result;
}
#define EM_ASM_DOUBLE(code, ...) emscripten_asm_const_double(#code _EM_ASM_PREP_ARGS(__VA_ARGS__))
