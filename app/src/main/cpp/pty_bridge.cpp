#include <jni.h>
#include <unistd.h>
#include <fcntl.h>
#include <termios.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <android/log.h>
#include <string>
#include <vector>

#define LOG_TAG "OpenCodePTY"
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)


static void sigchld_handler(int /* sig */) {
    int saved_errno = errno;
    while (waitpid(-1, nullptr, WNOHANG) > 0) {}
    errno = saved_errno;
}

static void install_sigchld_handler() {
    struct sigaction sa{};
    sa.sa_handler = sigchld_handler;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = SA_RESTART | SA_NOCLDSTOP;
    sigaction(SIGCHLD, &sa, nullptr);
}

static int create_pty(int *master_fd, int *slave_fd, int rows, int cols) {
    int mfd = posix_openpt(O_RDWR | O_NOCTTY);
    if (mfd < 0) {
        LOGE("posix_openpt failed: %s", strerror(errno));
        return -1;
    }
    if (grantpt(mfd) < 0 || unlockpt(mfd) < 0) {
        LOGE("grantpt/unlockpt failed: %s", strerror(errno));
        close(mfd);
        return -1;
    }
    char *sname = ptsname(mfd);
    if (!sname) {
        close(mfd);
        return -1;
    }
    int sfd = open(sname, O_RDWR | O_NOCTTY);
    if (sfd < 0) {
        LOGE("open slave pty failed: %s", strerror(errno));
        close(mfd);
        return -1;
    }
    struct winsize ws{};
    ws.ws_row = static_cast<unsigned short>(rows);
    ws.ws_col = static_cast<unsigned short>(cols);
    ioctl(mfd, TIOCSWINSZ, &ws);

    *master_fd = mfd;
    *slave_fd = sfd;
    return 0;
}

extern "C" JNIEXPORT jintArray JNICALL
Java_ai_opencode_android_ui_screens_PtyBridge_createSubprocess(
    JNIEnv *env,
    jobject /* thiz */,
    jstring cmd,
    jobjectArray args,
    jobjectArray envp,
    jstring cwd,
    jint rows,
    jint cols
) {
    const char *c_cmd = env->GetStringUTFChars(cmd, nullptr);
    const char *c_cwd = env->GetStringUTFChars(cwd, nullptr);

    int master_fd = -1, slave_fd = -1;
    if (create_pty(&master_fd, &slave_fd, rows, cols) < 0) {
        env->ReleaseStringUTFChars(cmd, c_cmd);
        env->ReleaseStringUTFChars(cwd, c_cwd);
        return nullptr;
    }

    jsize argc = env->GetArrayLength(args);
    std::vector<std::string> arg_storage;
    std::vector<char *> c_args;
    arg_storage.reserve(argc + 1);
    for (jsize i = 0; i < argc; i++) {
        auto s = static_cast<jstring>(env->GetObjectArrayElement(args, i));
        const char *cs = env->GetStringUTFChars(s, nullptr);
        arg_storage.emplace_back(cs);
        env->ReleaseStringUTFChars(s, cs);
        env->DeleteLocalRef(s);
    }
    for (auto &s : arg_storage) c_args.push_back(const_cast<char *>(s.c_str()));
    c_args.push_back(nullptr);

    jsize envc = env->GetArrayLength(envp);
    std::vector<std::string> env_storage;
    std::vector<char *> c_env;
    env_storage.reserve(envc + 1);
    for (jsize i = 0; i < envc; i++) {
        auto s = static_cast<jstring>(env->GetObjectArrayElement(envp, i));
        const char *cs = env->GetStringUTFChars(s, nullptr);
        env_storage.emplace_back(cs);
        env->ReleaseStringUTFChars(s, cs);
        env->DeleteLocalRef(s);
    }
    for (auto &s : env_storage) c_env.push_back(const_cast<char *>(s.c_str()));
    c_env.push_back(nullptr);

    install_sigchld_handler();
    pid_t pid = fork();
    if (pid == 0) {
        signal(SIGCHLD, SIG_DFL);
        close(master_fd);
        setsid();
        ioctl(slave_fd, TIOCSCTTY, 0);
        dup2(slave_fd, STDIN_FILENO);
        dup2(slave_fd, STDOUT_FILENO);
        dup2(slave_fd, STDERR_FILENO);
        if (slave_fd > STDERR_FILENO) close(slave_fd);

        if (c_cwd && strlen(c_cwd) > 0) {
            chdir(c_cwd);
        }
        execve(c_cmd, c_args.data(), c_env.data());
        _exit(127);
    }

    close(slave_fd);
    env->ReleaseStringUTFChars(cmd, c_cmd);
    env->ReleaseStringUTFChars(cwd, c_cwd);

    if (pid < 0) {
        close(master_fd);
        return nullptr;
    }

    jint out[2] = { master_fd, static_cast<jint>(pid) };
    jintArray res = env->NewIntArray(2);
    env->SetIntArrayRegion(res, 0, 2, out);
    return res;
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_ai_opencode_android_ui_screens_PtyBridge_readPty(
    JNIEnv *env,
    jobject /* thiz */,
    jint fd
) {
    char buf[4096];
    ssize_t n = read(fd, buf, sizeof(buf));
    if (n <= 0) return nullptr;
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(n));
    env->SetByteArrayRegion(arr, 0, static_cast<jsize>(n), reinterpret_cast<jbyte *>(buf));
    return arr;
}

extern "C" JNIEXPORT jint JNICALL
Java_ai_opencode_android_ui_screens_PtyBridge_writePty(
    JNIEnv *env,
    jobject /* thiz */,
    jint fd,
    jbyteArray data
) {
    jsize len = env->GetArrayLength(data);
    jbyte *bytes = env->GetByteArrayElements(data, nullptr);
    ssize_t written = write(fd, bytes, static_cast<size_t>(len));
    env->ReleaseByteArrayElements(data, bytes, JNI_ABORT);
    return static_cast<jint>(written);
}

extern "C" JNIEXPORT void JNICALL
Java_ai_opencode_android_ui_screens_PtyBridge_resizePty(
    JNIEnv * /* env */,
    jobject /* thiz */,
    jint fd,
    jint rows,
    jint cols
) {
    struct winsize ws{};
    ws.ws_row = static_cast<unsigned short>(rows);
    ws.ws_col = static_cast<unsigned short>(cols);
    ioctl(fd, TIOCSWINSZ, &ws);
}

extern "C" JNIEXPORT void JNICALL
Java_ai_opencode_android_ui_screens_PtyBridge_closePty(
    JNIEnv * /* env */,
    jobject /* thiz */,
    jint fd,
    jint pid
) {
    if (fd >= 0) close(fd);
    if (pid > 0) {
        kill(pid, SIGHUP);
        waitpid(pid, nullptr, WNOHANG);
    }
}
