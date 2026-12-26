import { describe, expect, it } from "bun:test";
import { findTestRun } from "./test-command.ts";

describe("a command that runs tests", () => {
  it.each([
    "bun test",
    "bun run test",
    "bun run test:unit --bail",
    "bun run --cwd apps/web test",
    "bun --filter '*' test",
    "bun run vitest",
    "npm test -- tests/reports/daily-sales.test.ts",
    "npm t",
    "npm --prefix web run test:e2e",
    "npm run test -w web",
    "npm exec -- jest",
    "pnpm -r test",
    "pnpm --filter web test",
    "pnpm exec vitest run",
    "yarn jest src",
    "yarn workspace web test",
    "yarn workspaces foreach -A run test",
    "npx vitest run --reporter=dot",
    "npx --yes vitest@3 run",
    "bunx playwright test",
    "./node_modules/.bin/jest",
    "node --test",
    "deno task test",
    "npx turbo run lint test",
    "nx run web:test",
    "nx run-many -t test",
    "pytest -q tests",
    "python3 -m pytest",
    "python -m unittest discover",
    "python -m coverage run -m pytest",
    "python manage.py test shop",
    "uv run --with httpx pytest",
    "poetry run python -m pytest",
    "go test ./...",
    "cargo +nightly test --workspace",
    "cargo nextest run",
    "dotnet test",
    "bundle exec rspec",
    "bin/rails test",
    "php artisan test",
    "vendor/bin/phpunit",
    "mvn -q -pl core test",
    "./mvnw verify",
    "./gradlew :app:testDebugUnitTest",
    "sbt 'testOnly shop.*'",
    "make -C api test",
    "xcodebuild -scheme Shop test",
    "./scripts/run-tests.sh",
    "bash test.sh",
    // Inside something longer.
    "cd web && CI=1 bun test",
    "timeout -k 5 60 npm test",
    "time env -u CI TZ=UTC npx jest",
    "bash -lc 'cd web && npm test'",
    "(cd web && npm test)",
    "npm test 2>&1",
  ])("is recognised, with its result: %s", (command) => {
    expect(findTestRun(command)).toEqual({ reportsResult: true });
  });

  it.each([
    "bun test 2>&1 | tail -20",
    "npm test; echo done",
    "npm test || true",
    "npm test &",
    "if npm test; then echo yes; fi",
    "result=$(npm test)",
    "bash -c 'npm test | tail'",
    "bash -c 'npm test' | tail",
    "npm test -- a | tail; npm test -- b",
  ])("is recognised when its result is lost: %s", (command) => {
    expect(findTestRun(command)).toEqual({ reportsResult: false });
  });
});

describe("a command that does not run tests", () => {
  it.each([
    "",
    "ls test",
    "test -f package.json",
    "[ -d tests ] && ls tests",
    "cat src/orders.test.ts",
    'grep -rn "npm test" docs',
    "git commit -m 'Run npm test'",
    'git commit -m "$(cat <<\'EOF\'\nAdd a "test"\n\nnpm test\nEOF\n)"',
    "cat > ci.sh <<EOF\nnpm test\nEOF",
    "echo hi # npm test",
    "bun add -d vitest",
    "npm install jest",
    "npx playwright install",
    "npx vitest --version",
    "pytest --collect-only",
    "cargo test --no-run",
    "cargo build",
    "go vet ./...",
    "bun run build",
    "npm run lint:test",
    "npm run test:types",
    "node test.js",
    "bun run test.ts",
    "make -C test build",
    "make TEST=1 build",
    "mvn verify -DskipTests",
    "./gradlew build -x test",
    "python manage.py migrate",
    // Nothing in the text says that it runs tests.
    "bun run check",
  ])("is not taken for one: %s", (command) => {
    expect(findTestRun(command)).toBeNull();
  });
});
