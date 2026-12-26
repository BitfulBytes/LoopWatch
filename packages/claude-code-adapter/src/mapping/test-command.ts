import { parseShellCommands } from "./shell-commands.ts";

export interface TestRun {
  /**
   * Whether the command fails when the tests do. Not so in `bun test | tail`, which returns what `tail` does.
   */
  reportsResult: boolean;
}

/** Programs that do nothing but run tests. */
const TEST_RUNNERS = new Set([
  ...[
    "ava",
    "jasmine",
    "jest",
    "mocha",
    "tap",
    "test-storybook",
    "vitest",
    "web-test-runner",
    "wtr",
  ],
  ...["nose2", "py.test", "pytest", "unittest"],
  ...["cucumber", "rspec"],
  ...["paratest", "pest", "phpunit"],
  ...["bats", "busted", "ctest", "ginkgo", "gotestsum"],
]);

/** Subcommands of those that do something else. */
const OTHER_SUBCOMMANDS = new Set(["bench", "init", "list"]);

/** Programs that run tests with one of these subcommands. */
const TEST_SUBCOMMANDS: Record<string, readonly string[]> = {
  anchor: ["test"],
  artisan: ["test"],
  bazel: ["test"],
  bazelisk: ["test"],
  cabal: ["test"],
  cargo: ["test", "t", "nextest"],
  craco: ["test"],
  crystal: ["spec"],
  cypress: ["run"],
  dart: ["test"],
  dotnet: ["test"],
  flutter: ["test"],
  forge: ["test"],
  go: ["test"],
  hardhat: ["test"],
  karma: ["start"],
  lein: ["test"],
  "manage.py": ["test"],
  meson: ["test"],
  mix: ["test"],
  ng: ["test", "e2e"],
  playwright: ["test"],
  rails: ["test", "test:all", "test:system"],
  "react-scripts": ["test"],
  stack: ["test"],
  swift: ["test"],
  "vue-cli-service": ["test:unit", "test:e2e"],
  xcodebuild: ["test", "test-without-building"],
};

/** Programs that run every target they are given. The pattern adds to the names that `isTestName` knows. */
const TARGET_RUNNERS: Record<string, RegExp | null> = {
  ant: null,
  gmake: null,
  gradle: /(?:^|:)(?:check|\w+Test)$/,
  gradlew: /(?:^|:)(?:check|\w+Test)$/,
  inv: null,
  invoke: null,
  just: null,
  lerna: null,
  make: null,
  mvn: /^(?:integration-test|verify)$/,
  mvnw: /^(?:integration-test|verify)$/,
  nx: null,
  rake: null,
  sbt: /(?:^|\/)test(?:Only|Quick)?(?:\s|$)/,
  task: null,
  turbo: null,
  zig: null,
};

/** They run scripts from the project, and most also the programs that it installed. */
const PACKAGE_MANAGERS = new Set(["bun", "composer", "deno", "npm", "pnpm", "yarn"]);

/** Subcommands of programs that run the command after them. A program without any is null. */
const COMMAND_RUNNERS: Record<string, readonly string[] | null> = {
  bundle: ["exec"],
  bunx: null,
  hatch: ["run"],
  npx: null,
  pdm: ["run"],
  php: null,
  pipenv: ["run"],
  pnpx: null,
  poetry: ["run"],
  rye: ["run"],
  uv: ["run"],
  uvx: null,
};

const SHELLS = new Set(["bash", "sh", "zsh"]);

/** What can stand before a command without changing which one it is. */
const PREFIXES = new Set([
  ...["!", "do", "elif", "else", "if", "then", "until", "while", "{"],
  ...["caffeinate", "command", "cross-env", "dotenv", "env", "exec", "nice", "nohup", "stdbuf"],
  ...["sudo", "time", "timeout", "xvfb-run"],
]);

/** Options with their value in the next word, which would otherwise look like a subcommand or target. */
const VALUE_OPTIONS: Record<string, readonly string[]> = {
  bun: ["--cwd", "--env-file", "--filter", "-F", "--preload", "-r"],
  cargo: ["--config", "--manifest-path"],
  dotenv: ["-e"],
  env: ["-C", "-u"],
  go: ["-C"],
  gradle: ["-b", "-c", "-p", "-x", "--exclude-task", "--project-dir"],
  gradlew: ["-b", "-c", "-p", "-x", "--exclude-task", "--project-dir"],
  just: ["-d", "-f", "--justfile", "--working-directory"],
  make: ["-C", "-f", "--directory", "--file"],
  mvn: ["-P", "-f", "-pl", "-s"],
  mvnw: ["-P", "-f", "-pl", "-s"],
  nice: ["-n"],
  npm: ["-C", "--package", "--prefix", "-w", "--workspace"],
  npx: ["-p", "--package"],
  nx: ["-p", "--exclude", "--project", "--projects"],
  pnpm: ["-C", "--dir", "-F", "--filter"],
  poetry: ["-C", "-P", "--directory", "--project"],
  rake: ["-f"],
  sudo: ["-u"],
  task: ["-d", "-t"],
  timeout: ["-k", "-s"],
  turbo: ["-F", "--filter"],
  uv: ["--directory", "--env-file", "--extra", "--group", "-p", "--project", "--python", "--with"],
  xcodebuild: [
    ...["-configuration", "-derivedDataPath", "-destination", "-project", "-scheme", "-sdk"],
    ...["-testPlan", "-workspace"],
  ],
  yarn: ["--cwd"],
};

/** With one of these, a test command only says something, or leaves the tests out. */
const NO_RUN_OPTIONS = new Set([
  ...["--help", "-h", "--version", "--dry-run"],
  ...[
    "--co",
    "--collect-only",
    "--list",
    "--listTests",
    "--list-tests",
    "--no-run",
    "--showConfig",
  ],
  ...["-DskipTests", "-DskipTests=true", "-Dmaven.test.skip=true"],
]);

/** Such as `test`, `test:unit`, `web-test` and `e2e`, but not `test:types` or `build:test`. */
const OTHER_WORK =
  /^(?:build|clean|data|db|fixtures|format|generate|install|lint|prepare|report|seed|server|setup|types|typecheck|update)$/;

/**
 * Whether a shell command runs tests, as far as its text can say. Null when it does not. A script whose
 * name says nothing about tests, such as `bun run check`, is not recognised.
 */
export function findTestRun(script: string): TestRun | null {
  const runs = parseShellCommands(script).flatMap(({ words, decidesResult }) => {
    const command = withoutPrefixes(words);
    const inner = shellScript(command);
    const run =
      inner === null ? isTestCommand(command) && { reportsResult: true } : findTestRun(inner);
    return run ? decidesResult && run.reportsResult : [];
  });
  return runs.length === 0 ? null : { reportsResult: runs.every(Boolean) };
}

/** The script in `bash -c "…"`. */
function shellScript([program = "", ...args]: readonly string[]): string | null {
  if (!SHELLS.has(programName(program))) return null;
  const option = args.findIndex((arg) => /^-[a-z]*c$/.test(arg));
  return option === -1 ? null : (args[option + 1] ?? null);
}

function withoutPrefixes(words: readonly string[]): readonly string[] {
  let command = words;
  while (true) {
    const [first = "", ...rest] = command;
    if (/^\w+=/.test(first)) command = rest;
    else if (PREFIXES.has(first)) {
      command = withoutOptions(first, rest);
      // How long it may take.
      if (first === "timeout") command = command.slice(1);
    } else return command;
  }
}

function isTestCommand([path = "", ...args]: readonly string[]): boolean {
  if (args.some((arg) => NO_RUN_OPTIONS.has(arg))) return false;
  const program = programName(path);
  const command = withoutOptions(program, args);
  const [subcommand = ""] = command;

  if (TEST_RUNNERS.has(program)) return !OTHER_SUBCOMMANDS.has(subcommand);
  if (PACKAGE_MANAGERS.has(program)) return isPackageTest(program, command);
  if (TEST_SUBCOMMANDS[program]?.includes(subcommand)) return true;

  const target = TARGET_RUNNERS[program];
  if (target !== undefined) {
    return positionals(program, args).some((name) => isTestName(name) || target?.test(name));
  }

  const runners = COMMAND_RUNNERS[program];
  if (runners === null) return isTestCommand(command);
  if (runners !== undefined) {
    return runners.includes(subcommand) && isTestCommand(withoutOptions(program, command.slice(1)));
  }

  if (/^(?:python[\d.]*|py|coverage)$/.test(program)) {
    const module = args.indexOf("-m");
    return isTestCommand(module === -1 ? command : args.slice(module + 1));
  }
  if (program === "node") return args.includes("--test") || isTestCommand(command);
  if (SHELLS.has(program)) return isTestCommand(command);

  // The project's own script, such as `./scripts/run-tests.sh`.
  const script = /^(?:.*\/)?([\w-]+?)(\.sh)?$/.exec(path);
  return (
    script !== null && (path.includes("/") || script[2] !== undefined) && isTestName(script[1])
  );
}

function isPackageTest(program: string, [subcommand = "", ...rest]: readonly string[]): boolean {
  const command = withoutOptions(program, rest);
  switch (subcommand) {
    case "test":
      return true;
    case "t":
    case "tst":
      return program === "npm" || program === "pnpm";
    case "run":
    case "run-script":
    case "task":
      return isTestName(command[0]) || isTestCommand(command);
    case "dlx":
    case "exec":
    case "x":
      return isTestCommand(command);
    // `yarn workspace web test` and `yarn workspaces foreach run test`.
    case "workspace":
      return isPackageTest(program, withoutOptions(program, command.slice(1)));
    case "foreach":
    case "workspaces":
      return isPackageTest(program, command);
    default:
      return program !== "npm" && (isTestName(subcommand) || isTestCommand([subcommand, ...rest]));
  }
}

/** Whether the name of a script or target says that it runs tests. */
function isTestName(name = ""): boolean {
  const parts = name.split(/[:_-]/);
  if (parts.some((part) => OTHER_WORK.test(part))) return false;
  return [parts[0], parts.at(-1)].some((part) => /^(?:tests?|specs?|e2e)$/.test(part ?? ""));
}

/** Without its folder, version and extension: `vitest` for `./node_modules/.bin/vitest` and `vitest@3`. */
function programName(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.replace(/(?<=.)@.*$/, "").replace(/\.(?:bat|cjs|cmd|exe|js|mjs|phar)$/, "");
}

/** From the first word that is not an option of the program itself. */
function withoutOptions(program: string, args: readonly string[]): readonly string[] {
  let index = 0;
  while (index < args.length && isOption(args[index])) {
    index += VALUE_OPTIONS[program]?.includes(args[index] ?? "") ? 2 : 1;
  }
  return args.slice(index);
}

function positionals(program: string, args: readonly string[]): string[] {
  return args.filter(
    (arg, index) =>
      !isOption(arg) &&
      !VALUE_OPTIONS[program]?.includes(args[index - 1] ?? "") &&
      !arg.includes("="),
  );
}

/** Also a toolchain, as in `cargo +nightly test`, and a variable, as in `env CI=1 jest`. */
function isOption(arg = ""): boolean {
  return /^[-+]/.test(arg) || /^\w+=/.test(arg);
}
