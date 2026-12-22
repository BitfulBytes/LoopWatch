// Concurrent spool writes: 30 writers at once, several strategies and sizes, repeated.
// Runs in LW_WORK so the disk is the same one the captures use.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WORK } from "./lib.ts";

const dir = join(WORK, "spool-test");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const appendTs = join(dir, "append.ts");
writeFileSync(
  appendTs,
  `import { appendFileSync } from "node:fs";\nappendFileSync(process.argv[2]!, await Bun.stdin.text());\n`,
);
const renameTs = join(dir, "rename.ts");
writeFileSync(
  renameTs,
  `import { renameSync, writeFileSync } from "node:fs";\nconst n = process.argv[2] + "/" + Date.now() + "-" + process.pid;\nwriteFileSync(n + ".tmp", await Bun.stdin.text());\nrenameSync(n + ".tmp", n + ".json");\n`,
);
const N = 30;
const rows = [];
for (const kb of [2, 40, 400])
  for (const how of ["cat >>", "Bun appendFileSync", "file + rename"]) {
    let corrupt = 0;
    let missing = 0;
    const rounds = 10;
    for (let r = 0; r < rounds; r++) {
      const target = join(dir, `t-${kb}-${r}-${how.replace(/\W/g, "")}`);
      if (how === "file + rename") mkdirSync(target);
      await Promise.all(
        Array.from({ length: N }, async (_, i) => {
          const body = `${JSON.stringify({ i, body: String(i % 10).repeat(kb * 1024) })}\n`;
          const cmd =
            how === "cat >>"
              ? ["sh", "-c", `cat >> ${target}`]
              : ["bun", how === "file + rename" ? renameTs : appendTs, target];
          const p = Bun.spawn(cmd, { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
          p.stdin.write(body);
          await p.stdin.end();
          await p.exited;
        }),
      );
      const text =
        how === "file + rename"
          ? readdirSync(target)
              .map((f) => readFileSync(join(target, f), "utf8"))
              .join("")
          : readFileSync(target, "utf8");
      const seen = new Set<number>();
      for (const l of text.split("\n").filter(Boolean)) {
        try {
          seen.add(JSON.parse(l).i);
        } catch {
          corrupt++;
        }
      }
      missing += N - seen.size;
      rmSync(target, { recursive: true, force: true });
    }
    const row = {
      sizeKB: kb,
      how,
      records: N * rounds,
      unreadable: missing,
      corruptLines: corrupt,
    };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
writeFileSync(join(WORK, "out", "spool.json"), JSON.stringify(rows, null, 2));
