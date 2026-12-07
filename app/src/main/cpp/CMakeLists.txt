# Invocado automáticamente por Gradle durante la compilación:
#   ./gradlew assembleRelease
cmake_minimum_required(VERSION 3.22.1)
project("opencode_native" LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(
    pty_bridge
    SHARED
    pty_bridge.cpp
)

add_library(
    node_bridge
    SHARED
    node_bridge.cpp
)

find_library(log-lib log)

target_link_libraries(
    pty_bridge
    ${log-lib}
)

target_link_libraries(
    node_bridge
    ${log-lib}
    dl
)
