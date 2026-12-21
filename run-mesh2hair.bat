@echo off
setlocal EnableExtensions EnableDelayedExpansion

title Mesh2Hair Studio Launcher
cd /d "%~dp0"

set "UPSTREAM_URL=https://github.com/vibegameengine/mesh-2-hair.git"
set "UPSTREAM_BRANCH=main"
set "SUBMODULE_DIR=packages\studio-engine"
set "DEV_PORT=3000"
set "DEPS_CHANGED=0"

echo ============================================================
echo   Mesh2Hair Studio - Update ^& Launch
echo ============================================================
echo.

where git >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Git is not installed or not on PATH.
    pause
    exit /b 1
)

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not on PATH.
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm is not installed or not on PATH.
    pause
    exit /b 1
)

REM ------------------------------------------------------------
REM 1. Check original project (upstream/main) for updates
REM ------------------------------------------------------------
git remote get-url upstream >nul 2>&1
if errorlevel 1 (
    echo [INFO] Adding upstream remote: %UPSTREAM_URL%
    git remote add upstream "%UPSTREAM_URL%"
)

for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD') do set "CURRENT_BRANCH=%%b"
echo [INFO] Local branch: !CURRENT_BRANCH!
echo [INFO] Checking upstream (%UPSTREAM_BRANCH%) for updates...

git fetch upstream %UPSTREAM_BRANCH% --quiet
if errorlevel 1 (
    echo [WARN] Could not reach upstream repository ^(offline or network issue^).
    echo [WARN] Continuing with your local copy.
) else (
    for /f "delims=" %%c in ('git rev-list --count HEAD..upstream/%UPSTREAM_BRANCH%') do set "BEHIND_COUNT=%%c"
    if "!BEHIND_COUNT!"=="0" (
        echo [OK] Already up to date with upstream/%UPSTREAM_BRANCH%.
    ) else (
        echo.
        echo [UPDATE] Found !BEHIND_COUNT! new commit^(s^) on upstream/%UPSTREAM_BRANCH%:
        git log --oneline -n 8 HEAD..upstream/%UPSTREAM_BRANCH%
        echo.
        choice /C YN /D Y /T 10 /M "Merge upstream updates and keep your changes [auto-yes in 10s]?"
        if errorlevel 2 (
            echo [INFO] Skipping upstream update for this run.
        ) else (
            call :UpdateRootRepo
            if errorlevel 1 exit /b 1
        )
    )
)

echo.

REM ------------------------------------------------------------
REM 2. Check packages/studio-engine submodule for updates
REM    (never resets or discards your local edits)
REM ------------------------------------------------------------
if exist "%SUBMODULE_DIR%\.git" (
    echo [INFO] Checking %SUBMODULE_DIR% for updates...
    git -C "%SUBMODULE_DIR%" fetch origin main --quiet
    if errorlevel 1 (
        echo [WARN] Could not reach studio-engine remote. Keeping local submodule.
    ) else (
        for /f "delims=" %%s in ('git -C "%SUBMODULE_DIR%" rev-list --count HEAD..origin/main') do set "SUB_BEHIND=%%s"
        if "!SUB_BEHIND!"=="0" (
            echo [OK] %SUBMODULE_DIR% is up to date with origin/main.
        ) else (
            echo.
            echo [UPDATE] Found !SUB_BEHIND! new commit^(s^) on studio-engine origin/main:
            git -C "%SUBMODULE_DIR%" log --oneline -n 6 HEAD..origin/main
            echo.
            choice /C YN /D N /T 10 /M "Merge studio-engine updates and keep local edits [auto-skip in 10s]?"
            if errorlevel 2 (
                echo [INFO] Skipping studio-engine update; local changes preserved.
            ) else (
                call :UpdateSubmodule
                if errorlevel 1 exit /b 1
            )
        )
    )
)

echo.

REM ------------------------------------------------------------
REM 3. Ensure dependencies are installed
REM ------------------------------------------------------------
if not exist "node_modules" (
    set "DEPS_CHANGED=1"
)
if "!DEPS_CHANGED!"=="1" (
    echo [INFO] Installing npm dependencies...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

REM ------------------------------------------------------------
REM 4. Launch Vite dev server and open browser
REM ------------------------------------------------------------
echo [INFO] Starting Mesh2Hair dev server on http://localhost:%DEV_PORT% ...
echo [INFO] Press Ctrl+C or close this window to stop the server.
echo.

ver >nul
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start "" http://localhost:%DEV_PORT%"
call npm run dev
set "EXIT_CODE=!errorlevel!"

if not "!EXIT_CODE!"=="0" (
    echo.
    echo [ERROR] Dev server exited with code !EXIT_CODE!.
    pause
)
exit /b !EXIT_CODE!

REM ============================================================
REM Subroutine: Safely merge upstream/main into current branch
REM             while preserving committed & uncommitted changes
REM ============================================================
:UpdateRootRepo
set "ROOT_STASHED=0"
set "BEFORE_PKG_HASH="
set "AFTER_PKG_HASH="

for /f "delims=" %%h in ('git rev-parse HEAD:package.json 2^>nul') do set "BEFORE_PKG_HASH=%%h"

REM Check for uncommitted changes excluding the submodule dirty marker
set "ROOT_DIRTY="
for /f "delims=" %%d in ('git status --porcelain --ignore-submodules=all') do set "ROOT_DIRTY=1"

if defined ROOT_DIRTY (
    echo [INFO] Stashing uncommitted local changes before update...
    git stash push --include-untracked -m "mesh2hair-auto-update"
    if errorlevel 1 (
        echo [ERROR] Failed to stash local changes. Aborting update safely.
        exit /b 1
    )
    set "ROOT_STASHED=1"
)

echo [INFO] Merging upstream/%UPSTREAM_BRANCH% into !CURRENT_BRANCH!...
git merge --no-edit upstream/%UPSTREAM_BRANCH%
if errorlevel 1 (
    echo.
    echo [CONFLICT] Merge conflicts occurred in:
    git diff --name-only --diff-filter=U
    echo.
    choice /C AM /M "[A]bort update and keep current version, or [M]anually resolve now?"
    if errorlevel 2 (
        echo [INFO] Leaving merge open for manual resolution.
        if "!ROOT_STASHED!"=="1" (
            echo [INFO] Remember your stashed edits are saved in: git stash list
        )
        pause
        exit /b 1
    ) else (
        echo [INFO] Aborting merge cleanly...
        git merge --abort
        if "!ROOT_STASHED!"=="1" (
            git stash pop
        )
        echo [OK] Restored your pre-update state.
        exit /b 0
    )
)

for /f "delims=" %%h in ('git rev-parse HEAD:package.json 2^>nul') do set "AFTER_PKG_HASH=%%h"
if not "!BEFORE_PKG_HASH!"=="!AFTER_PKG_HASH!" (
    echo [INFO] package.json changed during update; will run npm install.
    set "DEPS_CHANGED=1"
)

if "!ROOT_STASHED!"=="1" (
    echo [INFO] Re-applying your uncommitted local changes...
    git stash pop
    if errorlevel 1 (
        echo [WARN] Could not cleanly re-apply stashed changes.
        echo [WARN] Your edits are still safe in git stash. Check: git status
        pause
    )
)

echo [OK] Root repo updated cleanly with your changes preserved.
exit /b 0

REM ============================================================
REM Subroutine: Safely merge studio-engine origin/main
REM             while preserving uncommitted edits
REM ============================================================
:UpdateSubmodule
set "SUB_STASHED=0"
set "SUB_DIRTY="
for /f "delims=" %%d in ('git -C "%SUBMODULE_DIR%" status --porcelain') do set "SUB_DIRTY=1"

if defined SUB_DIRTY (
    echo [INFO] Stashing uncommitted studio-engine changes...
    git -C "%SUBMODULE_DIR%" stash push --include-untracked -m "studio-engine-auto-update"
    if errorlevel 1 (
        echo [ERROR] Failed to stash studio-engine changes. Skipping update.
        exit /b 1
    )
    set "SUB_STASHED=1"
)

echo [INFO] Merging origin/main into %SUBMODULE_DIR%...
git -C "%SUBMODULE_DIR%" merge --no-edit origin/main
if errorlevel 1 (
    echo.
    echo [CONFLICT] Conflicts in %SUBMODULE_DIR%:
    git -C "%SUBMODULE_DIR%" diff --name-only --diff-filter=U
    echo.
    choice /C AM /M "[A]bort submodule update and keep local copy, or [M]anually resolve?"
    if errorlevel 2 (
        echo [INFO] Leaving submodule merge open for manual resolution.
        if "!SUB_STASHED!"=="1" (
            echo [INFO] Remember your stashed edits in %SUBMODULE_DIR%: git stash list
        )
        pause
        exit /b 1
    ) else (
        git -C "%SUBMODULE_DIR%" merge --abort
        if "!SUB_STASHED!"=="1" (
            git -C "%SUBMODULE_DIR%" stash pop
        )
        echo [OK] Restored studio-engine to pre-update state.
        exit /b 0
    )
)

if "!SUB_STASHED!"=="1" (
    echo [INFO] Re-applying your studio-engine edits...
    git -C "%SUBMODULE_DIR%" stash pop
    if errorlevel 1 (
        echo [WARN] Could not cleanly re-apply studio-engine stash.
        echo [WARN] Your edits remain safe in git stash inside %SUBMODULE_DIR%.
        pause
    )
)

echo [OK] %SUBMODULE_DIR% updated cleanly with local edits preserved.
exit /b 0
