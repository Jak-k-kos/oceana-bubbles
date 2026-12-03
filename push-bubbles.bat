@echo off
setlocal EnableExtensions
rem ------------------------------------------------------------------
rem  push-bubbles.bat
rem  Sends the Oceana Owlbear extension (oceana-bubbles) up to GitHub.
rem  GitHub then builds it and publishes it at
rem  https://jak-k-kos.github.io/oceana-bubbles/manifest.json
rem
rem  Keep this file in the oceana-bubbles folder, next to package.json.
rem  Unzip a bubbles update over the folder, then double-click this.
rem ------------------------------------------------------------------

cd /d "%~dp0"
title Pushing oceana-bubbles

where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed, or Windows can't find it.
  echo Install it from https://git-scm.com and try again.
  goto :done
)

if not exist "package.json" (
  echo This file has to sit in the oceana-bubbles folder, next to package.json.
  echo It is in: %cd%
  goto :done
)

git rev-parse --is-inside-work-tree >nul 2>nul
if errorlevel 1 (
  echo This folder is not a git copy of the repository.
  echo Clone it once with:
  echo    git clone https://github.com/Jak-k-kos/oceana-bubbles.git
  goto :done
)

for /f "delims=" %%b in ('git branch --show-current') do set "BRANCH=%%b"
if "%BRANCH%"=="" set "BRANCH=main"

echo.
echo These files have changed:
echo ------------------------------------------------------------------
git status --short
echo ------------------------------------------------------------------
echo.

set "MSG="
set /p "MSG=What changed? (press Enter for a dated note): "
if "%MSG%"=="" set "MSG=Bubbles update %date% %time:~0,5%"

git add -A
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "%MSG%"
  if errorlevel 1 goto :failed
) else (
  echo Nothing new to commit. Sending anything not yet pushed.
)

echo.
echo Fetching anything already on GitHub first...
git pull --rebase origin %BRANCH%
if errorlevel 1 (
  echo.
  echo GitHub has changes that clash with yours. Nothing was pushed.
  echo Run "git rebase --abort" in this folder to put things back as they were.
  goto :done
)

echo.
echo Pushing to GitHub...
git push origin %BRANCH%
if errorlevel 1 goto :failed

echo.
echo Done. GitHub is building the extension now (about two minutes).
echo Watch it here: https://github.com/Jak-k-kos/oceana-bubbles/actions
echo When it shows a green tick, reload your Owlbear room.
goto :done

:failed
echo.
echo Something went wrong above. Nothing past that step was done.

:done
echo.
pause
endlocal
