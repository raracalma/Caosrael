import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { afterAll, describe, expect, it } from "vitest";

const testDirectory = mkdtempSync(path.join(tmpdir(), "caoschat-demo-seed-"));

function startDatabase(
  name: string,
  nodeEnv: "development" | "production",
  extraEnvironment: NodeJS.ProcessEnv = {},
) {
  const dataDirectory = path.join(testDirectory, name);
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", 'await import("./server/db.ts")'],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: nodeEnv,
        DATA_DIR: dataDirectory,
        DISABLE_DEMO_SEED: "false",
        ENABLE_DEMO_SEED: "false",
        ...extraEnvironment,
      },
      encoding: "utf8",
      timeout: 20_000,
    },
  );
  expect(
    result.status,
    `Inicialização falhou: ${result.stdout}\n${result.stderr}`,
  ).toBe(0);
  return path.join(dataDirectory, "caoschat.sqlite");
}

function readTable(databasePath: string, table: string) {
  const database = new Database(databasePath, { readonly: true });
  const rows = database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
  database.close();
  return rows;
}

afterAll(() => {
  rmSync(testDirectory, { recursive: true, force: true });
});

describe("seed de demonstração por ambiente", () => {
  it("não cria contas nem conversas por padrão em produção", () => {
    const databasePath = startDatabase("production-default", "production");

    expect(readTable(databasePath, "users")).toHaveLength(0);
    expect(readTable(databasePath, "chats")).toHaveLength(0);
  });

  it("mantém a demonstração local habilitada por padrão", () => {
    const databasePath = startDatabase("development-default", "development");
    const users = readTable(databasePath, "users") as Array<{
      display_name: string;
    }>;

    expect(users.map((user) => user.display_name).sort()).toEqual([
      "Ana Demo",
      "Bruno Demo",
      "Clara Demo",
    ]);
    expect(readTable(databasePath, "chats")).toHaveLength(2);
    expect(readTable(databasePath, "messages")).toHaveLength(6);
  });

  it("não altera dados já existentes quando a aplicação reinicia em produção", () => {
    const databasePath = startDatabase("existing-data", "development");
    const database = new Database(databasePath);
    database
      .prepare("UPDATE users SET display_name = ?, bio = ? WHERE display_name = ?")
      .run("Ana Personalizada", "Dados preservados", "Ana Demo");
    database
      .prepare("UPDATE messages SET body = ? WHERE body = ?")
      .run("Mensagem já existente e editada", "Oi, Bruno! Já viu o novo CaosChat?");
    database.close();

    const before = {
      users: readTable(databasePath, "users"),
      chats: readTable(databasePath, "chats"),
      messages: readTable(databasePath, "messages"),
      members: readTable(databasePath, "chat_members"),
    };
    startDatabase("existing-data", "production");
    const after = {
      users: readTable(databasePath, "users"),
      chats: readTable(databasePath, "chats"),
      messages: readTable(databasePath, "messages"),
      members: readTable(databasePath, "chat_members"),
    };

    expect(after).toEqual(before);
  });

  it("só habilita seed em produção com opt-in explícito", () => {
    const databasePath = startDatabase("production-opt-in", "production", {
      ENABLE_DEMO_SEED: "true",
    });

    expect(readTable(databasePath, "users")).toHaveLength(3);
  });
});
