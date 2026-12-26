@echo off
rem deps.cmd <exe or dll>...: the DLLs each file needs
for %%f in (%*) do dumpbin /nologo /dependents "%%~f"
