@echo off
rem ============================================================
rem  HUE NGHIA - Bat toan bo he thong de chay web tren may (dev)
rem  Cach dung: bam doi file nay. Tuy chon:  chay-web.bat /nobrowser
rem  Thu tu: Docker Desktop -> PostgreSQL -> Backend (8080) -> Frontend (5173)
rem  Dung lai: dong 2 cua so "HueNghia Backend" / "HueNghia Frontend",
rem            roi chay:  docker compose stop db
rem ============================================================
setlocal EnableExtensions
title HueNghia - Khoi dong he thong
set "ROOT=%~dp0"
set "BACKEND=%ROOT%src\backend"
set "FRONTEND=%ROOT%src\frontend"
set "DOCKER_UI=%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe"
if not exist "%DOCKER_UI%" set "DOCKER_UI=%ProgramFiles%\Docker\Docker\Docker Desktop.exe"

echo.
echo [1/4] Kiem tra Docker...
docker info >nul 2>&1
if not errorlevel 1 goto dockerok
if not exist "%DOCKER_UI%" goto nodocker
echo       Docker chua chay. Dang mo Docker Desktop, cho toi da 3 phut...
start "" "%DOCKER_UI%"
set /a tries=0
:waitdocker
docker info >nul 2>&1
if not errorlevel 1 goto dockerok
set /a tries+=1
if %tries% geq 36 goto dockertimeout
ping -n 6 127.0.0.1 >nul
goto waitdocker

:dockerok
echo       Docker san sang.
echo.
echo [2/4] Bat PostgreSQL ^(Docker^)...
pushd "%ROOT%"
docker compose up -d --wait db
if errorlevel 1 goto dbfail
popd

echo.
echo [3/4] Bat Backend ^(cong 8080^)...
netstat -ano | findstr /R /C:":8080 .*LISTENING" >nul
if not errorlevel 1 goto backendrunning
pushd "%BACKEND%"
if not exist "node_modules" (
  echo       Lan dau: dang cai thu vien backend, doi mot chut...
  call npm install
)
rem Lan nao cung cap nhat: code backend moi (git pull) thuong kem migration moi; thieu buoc nay thi DB cu hon code nen dang nhap loi 500.
echo       Cap nhat co so du lieu ^(prisma migrate deploy^)...
call npx prisma migrate deploy
if errorlevel 1 goto migratefail
echo       Sinh Prisma client ^(prisma generate^)...
call npx prisma generate
if errorlevel 1 goto generatefail
popd
start "HueNghia Backend" /D "%BACKEND%" cmd /k npm run dev
goto frontend
:backendrunning
echo       Backend da chay san, bo qua.
echo       Neu vua pull code backend moi: dong cua so "HueNghia Backend" roi chay lai file nay de cap nhat co so du lieu.

:frontend
echo.
echo [4/4] Bat Frontend ^(cong 5173^)...
netstat -ano | findstr /R /C:":5173 .*LISTENING" >nul
if not errorlevel 1 goto frontendrunning
if not exist "%FRONTEND%\node_modules" (
  echo       Lan dau: dang cai thu vien frontend, doi mot chut...
  pushd "%FRONTEND%"
  call npm install
  popd
)
start "HueNghia Frontend" /D "%FRONTEND%" cmd /k npm run dev
goto done
:frontendrunning
echo       Frontend da chay san, bo qua.

:done
echo.
echo ============================================================
echo  Xong. Web:      http://localhost:5173
echo        API:      http://localhost:8080/api
echo  Dang nhap lan dau: admin / ChangeMe123 ^(se bat doi mat khau^)
echo  Cua so Backend va Frontend phai de MO trong luc dung web.
echo ============================================================
if /i "%~1"=="/nobrowser" goto end
ping -n 9 127.0.0.1 >nul
start "" "http://localhost:5173"
goto end

:nodocker
echo.
echo LOI: Khong tim thay Docker Desktop. Hay cai Docker Desktop hoac mo no bang tay roi chay lai file nay.
goto fail
:dockertimeout
echo.
echo LOI: Docker khong san sang sau 3 phut. Mo Docker Desktop bang tay, doi "Engine running" roi chay lai.
goto fail
:dbfail
popd
echo.
echo LOI: Khong bat duoc PostgreSQL. Xem thong bao phia tren.
goto fail
:migratefail
popd
echo.
echo LOI: Khong cap nhat duoc co so du lieu ^(prisma migrate deploy^). Xem thong bao phia tren.
goto fail
:generatefail
popd
echo.
echo LOI: Khong sinh duoc Prisma client ^(prisma generate^). Neu bao file dang bi dung: tat moi cua so backend roi chay lai.
goto fail
:fail
echo.
pause
exit /b 1
:end
endlocal
exit /b 0
