#include <jni.h>
#include <dlfcn.h>
#include <stdlib.h>
#include <string.h>
#include <android/log.h>
#include <vector>
#include <string>

#define LOG_TAG "OpenCodeNode"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

typedef int (*NodeStartFn)(int argc, char *argv[]);

extern "C" JNIEXPORT jint JNICALL
Java_ai_opencode_android_service_NodeBridge_startNodeWithArguments(
    JNIEnv *env,
    jobject /* thiz */,
    jstring libNodePath,
    jobjectArray arguments
) {
    const char *c_lib_path = env->GetStringUTFChars(libNodePath, nullptr);
    void *handle = dlopen(c_lib_path, RTLD_NOW | RTLD_GLOBAL);
    env->ReleaseStringUTFChars(libNodePath, c_lib_path);

    if (!handle) {
        LOGE("dlopen(libnode.so) failed: %s", dlerror());
        return -1;
    }

    // nodejs-mobile exports _ZN4node5StartEiPPc
    auto start_fn = reinterpret_cast<NodeStartFn>(dlsym(handle, "_ZN4node5StartEiPPc"));
    if (!start_fn) {
        start_fn = reinterpret_cast<NodeStartFn>(dlsym(handle, "node_start"));
    }
    if (!start_fn) {
        LOGE("Could not find node::Start symbol in libnode.so");
        return -2;
    }

    jsize argc = env->GetArrayLength(arguments);
    std::vector<std::string> storage;
    std::vector<char *> argv;
    size_t total_len = 0;

    for (jsize i = 0; i < argc; i++) {
        auto jarg = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char *carg = env->GetStringUTFChars(jarg, nullptr);
        storage.emplace_back(carg);
        total_len += strlen(carg) + 1;
        env->ReleaseStringUTFChars(jarg, carg);
        env->DeleteLocalRef(jarg);
    }

    // libuv requires contiguous argv buffer
    std::vector<char> contiguous(total_len);
    char *cursor = contiguous.data();
    for (const auto &s : storage) {
        memcpy(cursor, s.c_str(), s.size() + 1);
        argv.push_back(cursor);
        cursor += s.size() + 1;
    }

    LOGI("Starting embedded nodejs-mobile with %d args", static_cast<int>(argc));
    return start_fn(static_cast<int>(argc), argv.data());
}

extern "C" JNIEXPORT void JNICALL
Java_ai_opencode_android_service_NodeBridge_setEnv(
    JNIEnv *env,
    jobject /* thiz */,
    jstring key,
    jstring value
) {
    const char *k = env->GetStringUTFChars(key, nullptr);
    const char *v = env->GetStringUTFChars(value, nullptr);
    setenv(k, v, 1);
    env->ReleaseStringUTFChars(key, k);
    env->ReleaseStringUTFChars(value, v);
}
