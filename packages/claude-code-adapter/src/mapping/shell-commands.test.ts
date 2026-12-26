import { describe, expect, it } from "bun:test";
import { parseShellCommands } from "./shell-commands.ts";

const commands = (script: string) => parseShellCommands(script).map(({ words }) => words.join(" "));

/** The commands that the script needs to succeed. */
const deciding = (script: string) =>
  parseShellCommands(script).flatMap(({ words, decidesResult }) =>
    decidesResult ? words.join(" ") : [],
  );

describe("the commands of a script", () => {
  it.each<[string, string[]]>([
    ["cd web && bun test; ls | head", ["cd web", "bun test", "ls", "head"]],
    ["one\ntwo &&\n  three \\\n  four", ["one", "two", "three four"]],
    ["(cd web && ls)", ["cd web", "ls"]],
    [`echo 'a; b' "c && d" e\\;f`, ["echo a; b c && d e;f"]],
    ["ls 2>&1 >/dev/null &>all.log -a < in", ["ls -a"]],
    ["ls # and more; rm x\npwd", ["ls", "pwd"]],
    ["cat > a.sh <<'EOF'\nnpm test\nEOF\nls", ["cat", "ls"]],
    ["cat <<-END | sort\n\tnpm test\n\tEND\nls", ["cat", "sort", "ls"]],
    ["cat <<< text; ls", ["cat", "ls"]],
    ["x=$(pwd) ls", ["x=$() ls", "pwd"]],
    ["echo $((1 + 2)); ls", ["echo $()", "ls", "1 + 2"]],
    ["", []],
  ])("%j are %j", (script, expected) => {
    expect(commands(script)).toEqual(expected);
  });

  it("do not include a message in a here-document, also when it has quotes", () => {
    const message = 'Fix it\n\nRun "\nnpm test\n" and (more';
    expect(commands(`git commit -m "$(cat <<'EOF'\n${message}\nEOF\n)" && ls`)).toEqual([
      "git commit -m $()",
      "ls",
      "cat",
    ]);
  });

  it.each(["echo 'a", 'echo "a', "echo $(a", "a)", "cat <<EOF\na", "a \\", "<<", "((("])(
    "are read from %j, which does not end well",
    (script) => {
      expect(() => parseShellCommands(script)).not.toThrow();
    },
  );
});

describe("the commands that decide the result", () => {
  it.each<[string, string[]]>([
    ["a && b", ["a", "b"]],
    ["a; b", ["b"]],
    ["a\nb\n", ["b"]],
    ["a | b", ["b"]],
    ["set -o pipefail; a | b", ["a", "b"]],
    ["a || b", []],
    ["a &", []],
    ["(a && b) | c", ["c"]],
    ["echo $(a)", ["echo $()"]],
    ["! a", []],
  ])("in %j are %j", (script, expected) => {
    expect(deciding(script)).toEqual(expected);
  });
});
