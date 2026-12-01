# Graph Report - HueNghia  (2026-10-24)

## Corpus Check
- 185 files · ~109,688 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 38 file(s) not represented in the graph (top: .css 20, (none) 6, .mmd 4)

## Summary
- 1578 nodes · 5073 edges · 66 communities
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 149 edges (avg confidence: 0.82)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54
- Community 55
- Community 56
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 62
- Community 63
- Community 64
- Community 65

## God Nodes (most connected - your core abstractions)
1. `AuthCtx` - 99 edges
2. `RequirePermission()` - 68 edges
3. `cx()` - 58 edges
4. `request()` - 54 edges
5. `Auth` - 52 edges
6. `conflict()` - 49 edges
7. `showToast()` - 49 edges
8. `Db` - 43 edges
9. `invalid()` - 41 edges
10. `react` - 41 edges

## Surprising Connections (you probably didn't know these)
- `messageOf()` --indirect_call--> `describeError()`  [INFERRED]
  src/frontend/entities/staff/api/employeeTypeApi.test.ts → src/frontend/shared/api/apiError.ts
- `messageOf()` --indirect_call--> `describeError()`  [INFERRED]
  src/frontend/shared/api/apiContract.test.ts → src/frontend/shared/api/apiError.ts
- `RouteModal()` --indirect_call--> `byOrder()`  [INFERRED]
  src/frontend/pages/admin-routes/ui/RouteModal.tsx → src/frontend/entities/network/model/lib.ts
- `RoutesPage()` --indirect_call--> `byOrder()`  [INFERRED]
  src/frontend/pages/admin-routes/ui/RoutesPage.tsx → src/frontend/entities/network/model/lib.ts
- `RegionsModal()` --indirect_call--> `byOrder()`  [INFERRED]
  src/frontend/pages/admin-stations/ui/RegionsModal.tsx → src/frontend/entities/network/model/lib.ts

## Import Cycles
- None detected.

## Communities (66 total, 0 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.08
Nodes (27): Auth, RequirePermission(), EmployeeTypesController, Body, Controller, Get, Param, Patch (+19 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (61): react, react-dom, actionClass(), actionLabel(), ActivityPage(), entityLabel(), src_frontend_pages_admin_activity_ui_activitypage_module, sumCounts() (+53 more)

### Community 2 - "Community 2"
Cohesion: 0.07
Nodes (53): ref_vitest, body, Call, calls, input, messageOf(), typeRow, EmployeeInput (+45 more)

### Community 3 - "Community 3"
Cohesion: 0.11
Nodes (20): conflict(), notFound(), AuthCtx, blankToNull(), inUseMessage(), storedSeatCount(), swapOrder(), cleanName() (+12 more)

### Community 4 - "Community 4"
Cohesion: 0.07
Nodes (37): class-validator, @nestjs/common, @nestjs/mapped-types, @prisma/client, ActivityService, LogEvent, Injectable, Who (+29 more)

### Community 5 - "Community 5"
Cohesion: 0.12
Nodes (20): invalid(), directionPath(), routeStationsError(), shortList(), auditOf(), cleanName(), DirectionsService, ids() (+12 more)

### Community 6 - "Community 6"
Cohesion: 0.11
Nodes (46): bookableSeatCount(), buildLayoutSeats(), colsFor(), DEFAULT_DRIVER_SEAT_LABEL, displayLabel(), naturalCompare(), normalizePlate(), SCOPE_LABEL (+38 more)

### Community 7 - "Community 7"
Cohesion: 0.08
Nodes (36): forbidden(), assertCeiling(), assertRoot(), assertScope(), isProtectedType(), typePermissions(), visibleStationIds(), accountPasswordError() (+28 more)

### Community 8 - "Community 8"
Cohesion: 0.13
Nodes (34): transportApi, ActiveBadge(), DeletedBadge(), YesNoBadge(), RoutesPage(), SeatLayoutsPage(), StaffConfigPage(), StaffStatsPage() (+26 more)

### Community 9 - "Community 9"
Cohesion: 0.16
Nodes (33): listAccounts(), toAccount(), toAudit(), toDirection(), toRegion(), toRoute(), toStation(), toStop() (+25 more)

### Community 10 - "Community 10"
Cohesion: 0.09
Nodes (39): create(), createDirection(), createRegion(), createRoute(), createStation(), createStopStation(), deleteDirection(), deleteRegion() (+31 more)

### Community 11 - "Community 11"
Cohesion: 0.16
Nodes (30): copyLabel(), directionPath(), groupByRegion(), nameOf(), normalizeAbbr(), RegionGroup, suggestAbbr(), Audit (+22 more)

### Community 12 - "Community 12"
Cohesion: 0.06
Nodes (24): admin, ag, anon, asUser(), bd, Client, codes, ct (+16 more)

### Community 13 - "Community 13"
Cohesion: 0.07
Nodes (27): admin, anon, C(), Client, emp(), ents, gone, L() (+19 more)

### Community 14 - "Community 14"
Cohesion: 0.09
Nodes (23): anon, Client, codes, dBody(), driver, eb(), ha, log() (+15 more)

### Community 15 - "Community 15"
Cohesion: 0.12
Nodes (34): duplicateRoute(), list(), createSeatLayout(), createVehicle(), createVehicleType(), deleteSeatCode(), deleteSeatLayout(), deleteVehicle() (+26 more)

### Community 16 - "Community 16"
Cohesion: 0.10
Nodes (31): DIRECTIONS, EMPLOYEES, GROUPS, LAYOUTS, layoutSeatCodes(), LEGACY_TYPE_CODE, main(), PERMISSIONS (+23 more)

### Community 17 - "Community 17"
Cohesion: 0.10
Nodes (30): container, installDevMocks(), AppRouter(), src_frontend_app_styles_global, activeStations(), audit(), check(), clone() (+22 more)

### Community 18 - "Community 18"
Cohesion: 0.14
Nodes (24): directionDeleteBlock(), regionDeactivateBlock(), regionDeleteBlock(), RouteRefs, routesUsingStation(), stationDeleteBlock(), route, validateRegion() (+16 more)

### Community 19 - "Community 19"
Cohesion: 0.10
Nodes (21): apply(), clone(), emp(), employees, err(), handleEmployeeRequest(), Row, sameSet() (+13 more)

### Community 20 - "Community 20"
Cohesion: 0.14
Nodes (16): react-router-dom, GuestOnly(), RequireAuth(), withReturnTo(), DEV_SESSION, ChangePasswordPage(), HomePage(), src_frontend_pages_home_ui_homepage_module (+8 more)

### Community 21 - "Community 21"
Cohesion: 0.15
Nodes (19): src_frontend_app_providers_sessionbootstrap_module, SessionBootstrap(), accountApi, getSessionState(), listeners, restoreSession(), setAnonymous(), setAuthenticated() (+11 more)

### Community 22 - "Community 22"
Cohesion: 0.21
Nodes (16): Session, loginByUsername(), LOGIN_ERROR_MESSAGES, toLoginErrorCode(), LoginCredentials, LoginErrorCode, LoginField, LoginFieldErrors (+8 more)

### Community 23 - "Community 23"
Cohesion: 0.18
Nodes (16): CHANGE_PASSWORD_MESSAGES, toChangePasswordErrorCode(), ChangePasswordErrorCode, ChangePasswordField, ChangePasswordFieldErrors, ChangePasswordValues, EMPTY, FIELD_ORDER (+8 more)

### Community 24 - "Community 24"
Cohesion: 0.15
Nodes (13): revokeSessions(), Body, Controller, Get, Injectable, Param, Patch, Post (+5 more)

### Community 25 - "Community 25"
Cohesion: 0.22
Nodes (14): toActivityLog(), ApiError, bad(), isNil(), optRows(), optStrOrNull(), reqEnum(), reqId() (+6 more)

### Community 26 - "Community 26"
Cohesion: 0.22
Nodes (21): ArrayMinSize, LayoutBody, LayoutSeatBody, SeatCodeBody, ArrayMaxSize, IsArray, IsBoolean, IsIn (+13 more)

### Community 27 - "Community 27"
Cohesion: 0.16
Nodes (16): ACTIVITY_CATEGORIES, ActivityCategory, ActivityLog, ActivityLogPage, ActivityLogQuery, listActivityLogs(), adminRow(), authRow() (+8 more)

### Community 28 - "Community 28"
Cohesion: 0.11
Nodes (18): argon2, class-transformer, @nestjs/cli, prisma, rxjs, tsx, @types/express, @types/node (+10 more)

### Community 29 - "Community 29"
Cohesion: 0.22
Nodes (12): ApiError, badRequest(), effectivePermissions(), hashToken(), newToken(), sessionTtlMs(), assertNotLimited(), clearFailures() (+4 more)

### Community 30 - "Community 30"
Cohesion: 0.17
Nodes (13): parseDate(), passwordError(), phoneError(), rolePrefix(), rolePrefixSelfCheck(), selfCheck(), usernameError(), ActivityLogsController (+5 more)

### Community 31 - "Community 31"
Cohesion: 0.25
Nodes (14): networkApi, byOrder(), src_frontend_entities_transport_ui_seatminipreview_module, PreviewLayout, SeatMiniPreview(), DirectionRow(), DirectionsModal(), toInput() (+6 more)

### Community 32 - "Community 32"
Cohesion: 0.19
Nodes (12): useLogout(), breadcrumbFor(), DASHBOARD_ITEM, LOGOUT_ICON, NAV_GROUPS, NavGroup, NavItem, AdminLayout() (+4 more)

### Community 33 - "Community 33"
Cohesion: 0.11
Nodes (17): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+9 more)

### Community 34 - "Community 34"
Cohesion: 0.16
Nodes (14): ref_express, ref_node_crypto, accountBlockReason(), AuthGuard, clearSessionCookie(), COOKIE_NAME, cookieOptions(), readCookie() (+6 more)

### Community 35 - "Community 35"
Cohesion: 0.30
Nodes (16): validateStation(), AccountModal(), LockModal(), RouteModal(), toInput(), TypeModal(), StationModal(), StopStationModal() (+8 more)

### Community 36 - "Community 36"
Cohesion: 0.21
Nodes (10): Req, Res, Authenticated(), Public(), AuthController, Body, Controller, Get (+2 more)

### Community 37 - "Community 37"
Cohesion: 0.39
Nodes (15): DirectionBody, RegionBody, RouteBody, StationBody, StopBody, ArrayMaxSize, IsArray, IsBoolean (+7 more)

### Community 38 - "Community 38"
Cohesion: 0.14
Nodes (13): compilerOptions, emitDecoratorMetadata, esModuleInterop, experimentalDecorators, module, outDir, rootDir, skipLibCheck (+5 more)

### Community 39 - "Community 39"
Cohesion: 0.26
Nodes (10): getCurrentSession(), isObject(), isSessionDto(), SessionDto, toSession(), PermissionKey, Role, SessionState (+2 more)

### Community 40 - "Community 40"
Cohesion: 0.20
Nodes (10): PermissionCatalog, CheckGroupPicker(), src_frontend_entities_staff_ui_permissionpicker_module, PermissionPicker(), ACCOUNT_FIELD_ORDER, AccountsPage(), isRoot(), src_frontend_pages_admin_accounts_ui_accountspage_module (+2 more)

### Community 41 - "Community 41"
Cohesion: 0.15
Nodes (13): scripts, build, db:deploy, db:migrate, db:seed, dev, lint, start (+5 more)

### Community 42 - "Community 42"
Cohesion: 0.23
Nodes (9): AccountInput, Account, AccountErrors, AccountField, AccountFormValues, PASSWORD_MIN, create, USERNAME_RE (+1 more)

### Community 43 - "Community 43"
Cohesion: 0.17
Nodes (11): @types/react, @types/react-dom, eslint, @eslint/js, typescript, typescript-eslint, vitest, name (+3 more)

### Community 44 - "Community 44"
Cohesion: 0.17
Nodes (12): devDependencies, eslint, @eslint/js, eslint-plugin-react-hooks, globals, @types/react, @types/react-dom, typescript (+4 more)

### Community 45 - "Community 45"
Cohesion: 0.22
Nodes (9): Catch, Module, @nestjs/core, @nestjs/platform-express, reflect-metadata, AppModule, ApiErrorFilter, bootstrap() (+1 more)

### Community 46 - "Community 46"
Cohesion: 0.18
Nodes (11): dependencies, argon2, class-transformer, class-validator, @nestjs/common, @nestjs/core, @nestjs/mapped-types, @nestjs/platform-express (+3 more)

### Community 47 - "Community 47"
Cohesion: 0.18
Nodes (11): devDependencies, eslint, @eslint/js, @nestjs/cli, prisma, tsx, @types/express, @types/node (+3 more)

### Community 48 - "Community 48"
Cohesion: 0.27
Nodes (8): displayLabel(), LayoutSeatIn, layoutSeatsError(), normalizePlate(), normalizeSeatCode(), type, TypeState, vehicleTypeError()

### Community 49 - "Community 49"
Cohesion: 0.29
Nodes (9): localSend(), ago(), clone(), err(), findUser(), handleAccountRequest(), Row, user() (+1 more)

### Community 50 - "Community 50"
Cohesion: 0.24
Nodes (9): body(), createEmployeeType(), listCatalogGroups(), listCatalogPermissions(), listEmployeeTypes(), Send, toGroup(), updateEmployeeType() (+1 more)

### Community 51 - "Community 51"
Cohesion: 0.22
Nodes (4): Query, ActivityLogsService, Get, Injectable

### Community 52 - "Community 52"
Cohesion: 0.20
Nodes (10): EmployeeBody, ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Max, MaxLength (+2 more)

### Community 53 - "Community 53"
Cohesion: 0.27
Nodes (10): CreateUser, StatusBody, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength (+2 more)

### Community 54 - "Community 54"
Cohesion: 0.42
Nodes (4): cleanName(), EmployeeTypesService, Injectable, typeView()

### Community 55 - "Community 55"
Cohesion: 0.29
Nodes (7): eslint-plugin-react-hooks, globals, ABOVE, fsdRules, LAYERS, patterns(), SLICED

### Community 56 - "Community 56"
Cohesion: 0.25
Nodes (8): ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, MaxLength, MinLength, TypeBody

### Community 57 - "Community 57"
Cohesion: 0.25
Nodes (8): scripts, build, check, dev, lint, preview, test, typecheck

### Community 58 - "Community 58"
Cohesion: 0.29
Nodes (5): ref_eslint_js, ref_typescript_eslint, CROSS, DEEP, UP

### Community 59 - "Community 59"
Cohesion: 0.33
Nodes (5): collection, compilerOptions, deleteOutDir, $schema, sourceRoot

### Community 60 - "Community 60"
Cohesion: 0.33
Nodes (4): src_frontend_shared_assets_login_bg, AuthLayout(), AuthLayoutProps, src_frontend_shared_ui_authlayout_authlayout_module

### Community 61 - "Community 61"
Cohesion: 0.60
Nodes (5): ChangePasswordDto, LoginDto, IsString, MaxLength, MinLength

### Community 62 - "Community 62"
Cohesion: 0.50
Nodes (4): listTripCounts(), qs(), TripCountRow, Row

### Community 63 - "Community 63"
Cohesion: 0.50
Nodes (3): ref_node_url, vite, @vitejs/plugin-react

### Community 64 - "Community 64"
Cohesion: 0.50
Nodes (4): dependencies, react, react-dom, react-router-dom

### Community 65 - "Community 65"
Cohesion: 0.50
Nodes (3): ImportMeta, ImportMetaEnv, *.module.css

## Knowledge Gaps
- **299 isolated node(s):** `UP`, `CROSS`, `DEEP`, `$schema`, `collection` (+294 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 432 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `bad()` connect `Community 25` to `Community 9`, `Community 27`, `Community 12`?**
  _High betweenness centrality (0.059) - this node is a cross-community bridge._
- **Why does `C()` connect `Community 13` to `Community 1`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Why does `react` connect `Community 1` to `Community 32`, `Community 2`, `Community 35`, `Community 6`, `Community 40`, `Community 8`, `Community 43`, `Community 11`, `Community 17`, `Community 18`, `Community 20`, `Community 21`, `Community 22`, `Community 23`, `Community 60`, `Community 31`?**
  _High betweenness centrality (0.049) - this node is a cross-community bridge._
- **What connects `UP`, `CROSS`, `DEEP` to the rest of the system?**
  _299 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.07757860711137232 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.05627545353572751 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.06784260515603799 - nodes in this community are weakly interconnected._