// The Windows side of the launcher, apart from the rest because windows.h and raylib.h share names.
#pragma once
#include <atomic>
#include <deque>
#include <filesystem>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

// A program running in the background, without a console window. Its output is collected line by line.
class Process
{
public:
    ~Process() { stop(); }
    // With a log file, the output goes there instead.
    bool start(const std::vector<std::wstring> &command, const std::filesystem::path &folder, const std::filesystem::path &log = {});
    void stop(); // ends it and everything it started
    bool running() const { return m_running; }
    int exitCode() const { return m_exitCode; }
    std::vector<std::string> takeLines();

private:
    void *m_process = nullptr;
    void *m_job = nullptr;
    void *m_output = nullptr;
    std::thread m_reader;
    std::mutex m_mutex;
    std::vector<std::string> m_lines;
    std::atomic<bool> m_running{false};
    std::atomic<int> m_exitCode{0};
};

std::filesystem::path programFolder();
std::filesystem::path homeFolder();
std::filesystem::path chooseDisc(void *window); // empty if cancelled
void openFile(const std::filesystem::path &file);
std::string narrow(const std::wstring &text); // to UTF-8
std::wstring widen(const std::string &text);
