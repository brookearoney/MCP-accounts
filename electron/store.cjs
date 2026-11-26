const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { safeStorage } = require("electron");
const { buildEndpoint, publicProfile } = require("./core.cjs");
const { serviceById } = require("./services.cjs");

class ProfileStore {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, "profiles.json");
    this.authRoot = path.join(userDataPath, "auth-profiles");
    this.data = { version: 1, profiles: [] };
    this.load();
  }

  load() {
    try {
      this.data = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      if (!Array.isArray(this.data.profiles)) throw new Error("Invalid profile store");
    } catch (error) {
      if (error.code !== "ENOENT") {
        const backup = `${this.filePath}.corrupt-${Date.now()}`;
        try { fs.copyFileSync(this.filePath, backup); } catch {}
      }
      this.data = { version: 1, profiles: [] };
    }
    fs.mkdirSync(this.authRoot, { recursive: true, mode: 0o700 });
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const temp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temp, this.filePath);
  }

  list() {
    return this.data.profiles.map(publicProfile);
  }

  get(id) {
    return this.data.profiles.find((profile) => profile.id === id);
  }

  upsert(input) {
    const service = serviceById[input.serviceId];
    if (!service) throw new Error("Unknown service");
    if (!input.label || !input.label.trim()) throw new Error("A connection name is required");

    const endpoint = buildEndpoint(service, input);
    if (!endpoint) throw new Error("This service needs a Streamable HTTP MCP endpoint");
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:" && parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
      throw new Error("MCP endpoints must use HTTPS, except localhost development endpoints");
    }

    const existing = input.id ? this.get(input.id) : undefined;
    const now = new Date().toISOString();
    const id = existing?.id || crypto.randomUUID();
    const authType = service.authModes.includes(input.authType) ? input.authType : service.authModes[0];
    const secret = typeof input.secret === "string" ? input.secret.trim() : "";
    const sourceId = service.id === "gmail" && !existing ? String(input.oauthClientSourceProfileId || "") : "";
    const source = sourceId ? this.get(sourceId) : undefined;
    if (sourceId && (source?.serviceId !== "gmail" || !source.oauthClientId || !source.encryptedOauthClientSecret)) {
      throw new Error("The selected Gmail OAuth client is no longer available. Choose another profile or enter a new client.");
    }
    const oauthClientId = source?.oauthClientId || String(input.oauthClientId || existing?.oauthClientId || "").trim();
    const oauthClientSecret = typeof input.oauthClientSecret === "string" ? input.oauthClientSecret.trim() : "";
    if (service.requiresOAuthClient && (!oauthClientId || (!oauthClientSecret && !source?.encryptedOauthClientSecret && !existing?.encryptedOauthClientSecret))) {
      throw new Error(`${service.name} needs an OAuth client ID and client secret before it can connect.`);
    }
    if (existing?.oauthClientId && oauthClientId !== existing.oauthClientId && !oauthClientSecret) {
      throw new Error("Enter the secret for the new OAuth client ID.");
    }
    // The official Higgsfield MCP authenticates with OAuth. Discard a legacy
    // API key when a profile is saved so it cannot be forwarded by the bridge.
    let encryptedSecret = service.id === "higgsfield" ? undefined : existing?.encryptedSecret;
    if (secret && service.id !== "higgsfield") {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("macOS secure storage is unavailable");
      encryptedSecret = safeStorage.encryptString(secret).toString("base64");
    }
    let encryptedOauthClientSecret = source?.encryptedOauthClientSecret || existing?.encryptedOauthClientSecret;
    if (oauthClientSecret) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("macOS secure storage is unavailable");
      encryptedOauthClientSecret = safeStorage.encryptString(oauthClientSecret).toString("base64");
    }
    const gmailClientChanged = service.id === "gmail" && existing
      && (oauthClientId !== existing.oauthClientId || Boolean(oauthClientSecret));
    let oauthCallbackPort = existing?.oauthCallbackPort || service.oauthCallbackPort;
    if (service.id === "gmail" && !oauthCallbackPort) {
      // Each account has its own callback listener when several bridges start together.
      const usedPorts = new Set(this.data.profiles.filter((item) => item.id !== id).map((item) => item.oauthCallbackPort));
      oauthCallbackPort = 40000 + (crypto.createHash("sha256").update(id).digest().readUInt16BE(0) % 20000);
      while (usedPorts.has(oauthCallbackPort)) oauthCallbackPort = 40000 + ((oauthCallbackPort - 39999) % 20000);
    }

    const profile = {
      id,
      serviceId: service.id,
      serviceName: service.name,
      label: input.label.trim(),
      accountHint: String(input.accountHint || "").trim(),
      scope: String(input.scope || "").trim(),
      endpoint,
      authType,
      oauthCallbackPort,
      headerName: String(input.headerName || "Authorization").trim(),
      headerPrefix: String(input.headerPrefix ?? "Bearer").trim(),
      readOnly: Boolean(input.readOnly),
      features: String(input.features || "").trim(),
      oauthClientId,
      status: gmailClientChanged || (service.id === "higgsfield" && existing?.authType !== "oauth") ? "ready" : (existing?.status || "ready"),
      lastError: "",
      encryptedSecret,
      encryptedOauthClientSecret,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const index = this.data.profiles.findIndex((candidate) => candidate.id === id);
    if (index >= 0) this.data.profiles[index] = profile;
    else this.data.profiles.unshift(profile);
    this.save();
    if (gmailClientChanged) fs.rmSync(path.join(this.authRoot, id), { recursive: true, force: true });
    return publicProfile(profile);
  }

  setStatus(id, status, lastError = "") {
    const profile = this.get(id);
    if (!profile) return;
    profile.status = status;
    profile.lastError = lastError;
    profile.updatedAt = new Date().toISOString();
    this.save();
  }

  remove(id) {
    const previousLength = this.data.profiles.length;
    this.data.profiles = this.data.profiles.filter((profile) => profile.id !== id);
    if (this.data.profiles.length === previousLength) return false;
    this.save();
    const authPath = path.join(this.authRoot, id);
    if (authPath.startsWith(`${this.authRoot}${path.sep}`)) {
      fs.rmSync(authPath, { recursive: true, force: true });
    }
    return true;
  }

  resetAuth(id) {
    const profile = this.get(id);
    if (!profile) throw new Error("Connection not found");
    const authPath = path.join(this.authRoot, id);
    if (authPath.startsWith(`${this.authRoot}${path.sep}`)) {
      fs.rmSync(authPath, { recursive: true, force: true });
    }
    profile.status = "ready";
    profile.lastError = "";
    profile.updatedAt = new Date().toISOString();
    this.save();
    return publicProfile(profile);
  }

  decryptSecret(profile) {
    if (!profile?.encryptedSecret) return "";
    if (!safeStorage.isEncryptionAvailable()) throw new Error("macOS secure storage is unavailable");
    return safeStorage.decryptString(Buffer.from(profile.encryptedSecret, "base64"));
  }

  decryptOauthClientSecret(profile) {
    if (!profile?.encryptedOauthClientSecret) return "";
    if (!safeStorage.isEncryptionAvailable()) throw new Error("macOS secure storage is unavailable");
    return safeStorage.decryptString(Buffer.from(profile.encryptedOauthClientSecret, "base64"));
  }

  authDirectory(id) {
    const directory = path.join(this.authRoot, id);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    return directory;
  }
}

module.exports = { ProfileStore };
