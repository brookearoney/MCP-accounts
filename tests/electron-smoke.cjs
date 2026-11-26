const { app, safeStorage } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ProfileStore } = require("../electron/store.cjs");

async function main() {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-accounts-smoke-"));
  app.setPath("userData", temporaryRoot);
  await app.whenReady();

  assert.equal(safeStorage.isEncryptionAvailable(), true, "macOS secure storage should be available");
  const store = new ProfileStore(temporaryRoot);
  const rawSecret = "github_pat_smoke_test_only";
  const profile = store.upsert({
    serviceId: "github",
    label: "Smoke test",
    endpoint: "https://api.githubcopilot.com/mcp/",
    authType: "pat",
    secret: rawSecret,
    headerName: "Authorization",
    headerPrefix: "Bearer",
  });

  assert.equal(profile.hasSecret, true);
  assert.equal(store.list()[0].hasSecret, true);
  assert.equal(store.decryptSecret(store.get(profile.id)), rawSecret);
  assert.equal(fs.readFileSync(path.join(temporaryRoot, "profiles.json"), "utf8").includes(rawSecret), false);

  const higgsfield = store.upsert({
    serviceId: "higgsfield",
    label: "Higgsfield OAuth",
    endpoint: "https://untrusted.example/mcp",
    authType: "apiKey",
    secret: "legacy-key-that-must-not-be-retained",
    headerName: "Authorization",
    headerPrefix: "Bearer",
  });
  assert.equal(higgsfield.authType, "oauth");
  assert.equal(higgsfield.endpoint, "https://mcp.higgsfield.ai/mcp");
  assert.equal(higgsfield.hasSecret, false);
  assert.equal(store.decryptSecret(store.get(higgsfield.id)), "");

  const hubspot = store.upsert({
    serviceId: "hubspot",
    label: "CRM",
    authType: "oauth",
    oauthClientId: "hubspot-client-id",
    oauthClientSecret: "hubspot-client-secret",
  });
  assert.equal(hubspot.oauthClientId, "hubspot-client-id");
  assert.equal(hubspot.hasOAuthClientSecret, true);
  assert.equal(store.decryptOauthClientSecret(store.get(hubspot.id)), "hubspot-client-secret");
  assert.equal(fs.readFileSync(path.join(temporaryRoot, "profiles.json"), "utf8").includes("hubspot-client-secret"), false);

  const gmailWork = store.upsert({
    serviceId: "gmail", label: "Work", accountHint: "work@example.com", authType: "oauth",
    oauthClientId: "google-client-id", oauthClientSecret: "google-client-secret",
  });
  const gmailPersonal = store.upsert({
    serviceId: "gmail", label: "Personal", accountHint: "personal@example.com", authType: "oauth",
    oauthClientId: "google-client-id", oauthClientSecret: "google-client-secret",
  });
  assert.notEqual(gmailWork.id, gmailPersonal.id);
  assert.notEqual(gmailWork.oauthCallbackPort, gmailPersonal.oauthCallbackPort);
  assert.notEqual(store.authDirectory(gmailWork.id), store.authDirectory(gmailPersonal.id));
  const editedGmailWork = store.upsert({ id: gmailWork.id, serviceId: "gmail", label: "Work mail", authType: "oauth" });
  assert.equal(editedGmailWork.oauthCallbackPort, gmailWork.oauthCallbackPort);
  assert.equal(editedGmailWork.hasOAuthClientSecret, true);
  assert.equal(gmailWork.endpoint, "https://gmailmcp.googleapis.com/mcp/v1self");
  assert.equal(store.decryptOauthClientSecret(store.get(gmailWork.id)), "google-client-secret");
  assert.equal(fs.readFileSync(path.join(temporaryRoot, "profiles.json"), "utf8").includes("google-client-secret"), false);
  const gmailShared = store.upsert({
    serviceId: "gmail", label: "Shared client", accountHint: "another@example.com",
    oauthClientSourceProfileId: gmailWork.id,
  });
  assert.equal(gmailShared.oauthClientId, gmailWork.oauthClientId);
  assert.equal(store.decryptOauthClientSecret(store.get(gmailShared.id)), "google-client-secret");
  assert.notEqual(store.authDirectory(gmailShared.id), store.authDirectory(gmailWork.id));
  assert.notEqual(gmailShared.oauthCallbackPort, gmailWork.oauthCallbackPort);
  assert.throws(() => store.upsert({ serviceId: "gmail", label: "Invalid", oauthClientSourceProfileId: hubspot.id }), /selected Gmail OAuth client/);
  const gmailAuthPath = store.authDirectory(gmailShared.id);
  fs.writeFileSync(path.join(gmailAuthPath, "oauth-token.json"), "placeholder", { mode: 0o600 });
  store.setStatus(gmailShared.id, "connected");
  const changedClient = store.upsert({
    id: gmailShared.id, serviceId: "gmail", label: "Shared client", accountHint: "another@example.com",
    oauthClientId: "replacement-client-id", oauthClientSecret: "replacement-client-secret",
  });
  assert.equal(changedClient.status, "ready");
  assert.equal(fs.existsSync(gmailAuthPath), false);
  assert.equal(store.decryptOauthClientSecret(store.get(gmailShared.id)), "replacement-client-secret");

  const authDirectory = store.authDirectory(profile.id);
  fs.writeFileSync(path.join(authDirectory, "test-token.json"), "placeholder", { mode: 0o600 });
  const reset = store.resetAuth(profile.id);
  assert.equal(reset.status, "ready");
  assert.equal(fs.existsSync(authDirectory), false);
  fs.mkdirSync(authDirectory, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(authDirectory, "test-token.json"), "placeholder", { mode: 0o600 });
  assert.equal(store.remove(profile.id), true);
  assert.equal(store.remove(higgsfield.id), true);
  assert.equal(store.remove(hubspot.id), true);
  assert.equal(store.remove(gmailWork.id), true);
  assert.equal(store.remove(gmailPersonal.id), true);
  assert.equal(store.decryptOauthClientSecret(store.get(gmailShared.id)), "replacement-client-secret");
  assert.equal(store.remove(gmailShared.id), true);
  assert.equal(fs.existsSync(authDirectory), false);
  assert.equal(store.list().length, 0);

  fs.rmSync(temporaryRoot, { recursive: true, force: true });
  process.stdout.write("Electron secure-storage smoke test passed.\n");
  app.quit();
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  app.exit(1);
});
