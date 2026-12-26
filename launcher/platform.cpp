#include "platform.h"

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <commdlg.h>
#include <shellapi.h>

namespace
{
    // As CommandLineToArgvW takes it apart again
    std::wstring quoted(const std::wstring &text)
    {
        std::wstring result = L"\"";
        size_t slashes = 0;
        for (const wchar_t c : text)
        {
            if (c == L'\\')
            {
                ++slashes;
                continue;
            }
            result.append(c == L'"' ? slashes * 2 + 1 : slashes, L'\\');
            slashes = 0;
            result += c;
        }
        return result.append(slashes * 2, L'\\') + L"\"";
    }
}

bool Process::start(const std::vector<std::wstring> &command, const std::filesystem::path &folder, const std::filesystem::path &log)
{
    stop();
    SECURITY_ATTRIBUTES inherit{sizeof(inherit), nullptr, TRUE};
    HANDLE read = nullptr;
    HANDLE write = nullptr;
    if (!log.empty())
        write = CreateFileW(log.c_str(), GENERIC_WRITE, FILE_SHARE_READ, &inherit, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    else if (CreatePipe(&read, &write, &inherit, 0))
        SetHandleInformation(read, HANDLE_FLAG_INHERIT, 0);
    if (write == nullptr || write == INVALID_HANDLE_VALUE)
        return false;

    std::wstring line;
    for (const std::wstring &part : command)
        line += (line.empty() ? L"" : L" ") + quoted(part);
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    startup.dwFlags = STARTF_USESTDHANDLES;
    // An empty input, for programs that expect to have one
    const HANDLE nothing = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &inherit, OPEN_EXISTING, 0, nullptr);
    startup.hStdInput = nothing;
    startup.hStdOutput = write;
    startup.hStdError = write;
    PROCESS_INFORMATION info{};
    const BOOL started = CreateProcessW(nullptr, line.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW | CREATE_SUSPENDED, nullptr,
                                        folder.c_str(), &startup, &info);
    CloseHandle(write);
    CloseHandle(nothing);
    if (!started)
    {
        if (read)
            CloseHandle(read);
        return false;
    }
    // Builds start many programs of their own; the job ends them together. A game keeps running without the launcher.
    m_job = CreateJobObjectW(nullptr, nullptr);
    if (log.empty())
    {
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit{};
        limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(m_job, JobObjectExtendedLimitInformation, &limit, sizeof(limit));
    }
    AssignProcessToJobObject(m_job, info.hProcess);
    ResumeThread(info.hThread);
    CloseHandle(info.hThread);
    m_process = info.hProcess;
    m_output = read;
    m_running = true;
    m_reader = std::thread([this]
    {
        std::string rest;
        char buffer[4096];
        DWORD size = 0;
        while (m_output && ReadFile(m_output, buffer, sizeof(buffer), &size, nullptr) && size != 0)
        {
            rest.append(buffer, size);
            std::lock_guard lock(m_mutex);
            for (size_t end; (end = rest.find('\n')) != std::string::npos; rest.erase(0, end + 1))
                m_lines.push_back(rest.substr(0, end > 0 && rest[end - 1] == '\r' ? end - 1 : end));
        }
        WaitForSingleObject(m_process, INFINITE);
        DWORD code = 1;
        GetExitCodeProcess(m_process, &code);
        m_exitCode = static_cast<int>(code);
        m_running = false;
    });
    return true;
}

void Process::stop()
{
    // A game (no pipe) is left alone
    if (m_job && m_output && m_running)
        TerminateJobObject(m_job, 1);
    if (m_reader.joinable())
    {
        if (m_output || !m_running)
            m_reader.join();
        else
            m_reader.detach();
    }
    for (void **handle : {&m_output, &m_process, &m_job})
    {
        if (*handle)
            CloseHandle(*handle);
        *handle = nullptr;
    }
    m_running = false;
    std::lock_guard lock(m_mutex);
    m_lines.clear();
}

std::vector<std::string> Process::takeLines()
{
    std::lock_guard lock(m_mutex);
    return std::exchange(m_lines, {});
}

std::filesystem::path programFolder()
{
    wchar_t name[4096];
    GetModuleFileNameW(nullptr, name, static_cast<DWORD>(std::size(name)));
    return std::filesystem::path(name).parent_path();
}

std::filesystem::path homeFolder()
{
    wchar_t name[4096];
    return GetEnvironmentVariableW(L"USERPROFILE", name, static_cast<DWORD>(std::size(name))) ? std::filesystem::path(name) : programFolder();
}

std::filesystem::path chooseDisc(void *window)
{
    wchar_t name[4096] = L"";
    OPENFILENAMEW dialog{};
    dialog.lStructSize = sizeof(dialog);
    dialog.hwndOwner = static_cast<HWND>(window);
    dialog.lpstrFilter = L"PlayStation 2 disc images (*.iso)\0*.iso\0All files\0*.*\0";
    dialog.lpstrFile = name;
    dialog.nMaxFile = static_cast<DWORD>(std::size(name));
    dialog.lpstrTitle = L"Choose the image of your own disc";
    dialog.Flags = OFN_FILEMUSTEXIST | OFN_HIDEREADONLY | OFN_NOCHANGEDIR;
    return GetOpenFileNameW(&dialog) ? std::filesystem::path(name) : std::filesystem::path();
}

void openFile(const std::filesystem::path &file)
{
    ShellExecuteW(nullptr, L"open", file.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
}

std::string narrow(const std::wstring &text)
{
    std::string result(static_cast<size_t>(WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0, nullptr, nullptr)), '\0');
    WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), result.data(), static_cast<int>(result.size()), nullptr, nullptr);
    return result;
}

std::wstring widen(const std::string &text)
{
    std::wstring result(static_cast<size_t>(MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0)), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), result.data(), static_cast<int>(result.size()));
    return result;
}
