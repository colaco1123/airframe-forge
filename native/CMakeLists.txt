cmake_minimum_required(VERSION 3.16)
project(nf_core CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# Results must match JavaScript bit for bit, so never fuse multiply and add.
if(MSVC)
  set(NF_FLAGS /fp:precise /W4)
else()
  set(NF_FLAGS -ffp-contract=off -fno-math-errno -Wall -Wextra -Wpedantic)
endif()

add_library(nf_core STATIC src/nf_core.cpp)
target_include_directories(nf_core PUBLIC include)
target_compile_options(nf_core PRIVATE ${NF_FLAGS})

enable_testing()
add_executable(nf_tests tests/test_nf.cpp)
target_link_libraries(nf_tests PRIVATE nf_core)
target_compile_options(nf_tests PRIVATE ${NF_FLAGS})
target_compile_definitions(nf_tests PRIVATE NF_WEIGHTS_JS="${CMAKE_CURRENT_SOURCE_DIR}/../js/nf-weights.js")
add_test(NAME nf_core COMMAND nf_tests)

# cmake --build build --target wasm rebuilds js/nf-core.wasm (needs clang with the wasm32 target and wasm-ld).
add_custom_target(wasm COMMAND sh ${CMAKE_CURRENT_SOURCE_DIR}/build-wasm.sh
  WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR} USES_TERMINAL)
