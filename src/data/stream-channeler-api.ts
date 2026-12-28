// TODO: Validate

import { formatEpisodeLabel, internetArchiveUploaderTitleAndEpisodeLabel } from "./episode-titles";
import {
  arrayOfObjects,
  arrayOfStrings,
  isJsonObject,
  type JsonObject,
  optionalNumber,
  optionalObject,
  optionalString,
  requiredArray,
  requiredBoolean,
  requiredNumber,
  requiredObject,
  requiredString,
} from "./json-fields";
import {
  type AutomaticRefreshResult,
  type ChannelListItem,
  type ChannelOrderChoice,
  type ChannelRefreshSettings,
  channelRefreshSettingsJson,
  type DeviceSignInCode,
  type DeviceSignInToken,
  type EpisodeTitleVersions,
  GUIDE_SCOPE_QUERY_VALUES,
  type GuideScope,
  type GuideVideo,
  type GuideVideosPage,
  type PotentialDuplicateEpisodeSettingChanges,
  potentialDuplicateEpisodeSettingChangesJson,
  type SignedInUser,
  type SourcePreference,
  type SourcePreferenceWithEpisodeAvailability,
} from "./models";
import type { SecretVault, SecretVaultCreate } from "./secret-vault";

export const API_ORIGIN = "https://api.streamchanneler.com";
const WEBSITE_ORIGIN = "https://streamchanneler.com";
const WEBSITE_ASSETS_PATH = "/assets/";
const REQUEST_TIMEOUT = 30_000;
// The most saved channel orders read at once. Users save far fewer than this.
const OWNED_CHANNEL_ORDER_LIMIT = 100;

// TODO: Validate
export class ApiException extends Error {
  readonly statusCode: number;
  readonly isSignInRejected: boolean;

  // TODO: Validate
  constructor(statusCode: number, message: string, isSignInRejected = false) {
    super(message);
    this.name = "ApiException";
    this.statusCode = statusCode;
    this.isSignInRejected = isSignInRejected;
  }
}

type AuthorizationMode = "NONE" | "OPTIONAL" | "REQUIRED";

// TODO: Validate
export class StreamChannelerApi {
  private readonly readAccessToken: () => string | null;
  private readonly readLocalSourcePreferences: () => SourcePreference[] | null;

  // TODO: Validate
  constructor(readAccessToken: () => string | null, readLocalSourcePreferences: () => SourcePreference[] | null) {
    this.readAccessToken = readAccessToken;
    this.readLocalSourcePreferences = readLocalSourcePreferences;
  }

  // TODO: Validate
  async logIn(usernameOrEmail: string, password: string): Promise<string> {
    const loginFormBody = new URLSearchParams({
      grant_type: "password",
      username: usernameOrEmail,
      password,
    }).toString();
    const loginResponseJson = await this.requestJson("POST", apiUrl("/login/access-token"), "NONE", {
      body: loginFormBody,
      contentType: "application/x-www-form-urlencoded",
    });
    return requiredString(loginResponseJson, "access_token");
  }

  // TODO: Validate
  /** Requests a device sign-in code with the device's public key, which the approving browser encrypts the secrets key to. */
  async requestDeviceSignInCode(devicePublicKeyBase64: string): Promise<DeviceSignInCode> {
    const deviceCodeJson = await this.requestJson("POST", apiUrl("/login/device-code"), "NONE", {
      body: JSON.stringify({ public_key: devicePublicKeyBase64 }),
    });
    return {
      deviceCode: requiredString(deviceCodeJson, "device_code"),
      userCode: requiredString(deviceCodeJson, "user_code"),
      verificationUri: requiredString(deviceCodeJson, "verification_uri"),
      expiresInSeconds: requiredNumber(deviceCodeJson, "expires_in"),
      pollIntervalSeconds: requiredNumber(deviceCodeJson, "interval"),
    };
  }

  // TODO: Validate
  /** Returns the device's access token, or null until a signed-in user enters the device's user code. */
  async exchangeDeviceSignInCode(deviceCode: string): Promise<DeviceSignInToken | null> {
    const deviceTokenJson = await this.requestJson("POST", apiUrl("/login/device-token"), "NONE", {
      body: JSON.stringify({ device_code: deviceCode }),
    });
    const accessToken = optionalString(deviceTokenJson, "access_token");
    if (accessToken === null) return null;
    return {
      accessToken,
      approverPublicKey: optionalString(deviceTokenJson, "approver_public_key"),
      transferWrappedSecretsKey: optionalString(deviceTokenJson, "transfer_wrapped_secrets_key"),
    };
  }

  // TODO: Validate
  async signOutDevice(signedOutAccessToken: string): Promise<void> {
    await sendRequest(
      "DELETE",
      apiUrl("/users/me/devices/current"),
      signedOutAccessToken,
      await this.localSourcePreferencesQuery(),
      null,
      "application/json",
    );
  }

  // TODO: Validate
  async fetchSignedInUser(): Promise<SignedInUser> {
    const userJson = await this.requestJson("GET", apiUrl("/users/me"), "REQUIRED");
    return { username: requiredString(userJson, "username"), userJson };
  }

  // TODO: Validate
  async updateChannelRefreshSettings(channelId: string, channelRefreshSettings: ChannelRefreshSettings): Promise<void> {
    await this.request(
      "PUT",
      apiUrl(`/users/me/channel-refresh-settings/${encodeURIComponent(channelId)}`),
      "REQUIRED",
      {
        body: JSON.stringify(channelRefreshSettingsJson(channelRefreshSettings)),
      },
    );
  }

  // TODO: Validate
  /** Returns the user's encrypted secrets, or null when the user has none yet. */
  async fetchSecretVault(): Promise<SecretVault | null> {
    const secretVaultJson: unknown = JSON.parse(
      await this.request("GET", apiUrl("/users/me/secret-vault"), "REQUIRED"),
    );
    return secretVaultJson === null ? null : secretVaultFromJson(secretVaultJson);
  }

  // TODO: Validate
  async createSecretVault(secretVaultCreate: SecretVaultCreate): Promise<SecretVault> {
    return secretVaultFromJson(
      await this.requestJson("POST", apiUrl("/users/me/secret-vault"), "REQUIRED", {
        body: JSON.stringify(secretVaultCreate),
      }),
    );
  }

  // TODO: Validate
  /** Replaces the encrypted secrets. The server refuses with 409 when revision is no longer the stored one. */
  async updateSecretVault(encryptedSecretsBase64: string, revision: number): Promise<SecretVault> {
    return secretVaultFromJson(
      await this.requestJson("PUT", apiUrl("/users/me/secret-vault"), "REQUIRED", {
        body: JSON.stringify({ encrypted_secrets: encryptedSecretsBase64, revision }),
      }),
    );
  }

  // TODO: Validate
  /** Saves the account's duplicate episode settings and returns the updated user. */
  async updatePotentialDuplicateEpisodeSettings(
    potentialDuplicateEpisodeSettingChanges: PotentialDuplicateEpisodeSettingChanges,
  ): Promise<SignedInUser> {
    const updatedPreferencesJson = await this.requestJson("PUT", apiUrl("/users/me/preferences"), "REQUIRED", {
      body: JSON.stringify(potentialDuplicateEpisodeSettingChangesJson(potentialDuplicateEpisodeSettingChanges)),
    });
    const updatedUserJson = requiredObject(updatedPreferencesJson, "user");
    return { username: requiredString(updatedUserJson, "username"), userJson: updatedUserJson };
  }

  // TODO: Validate
  /**
   * Returns every source with its episode count, in the order that requests from this client apply. With
   * readsSavedDefault, returns the account's saved default order instead.
   */
  async fetchSourcePreferences(readsSavedDefault: boolean): Promise<SourcePreferenceWithEpisodeAvailability[]> {
    const sourcePreferencesQuery: [string, string][] = readsSavedDefault ? [["saved_default", "true"]] : [];
    const sourcePreferencesResponseText = await this.request(
      "GET",
      apiUrl("/users/me/source-preferences", sourcePreferencesQuery),
      "REQUIRED",
    );
    return arrayOfObjects(parseJsonArray(sourcePreferencesResponseText)).map((sourcePreferenceJson) => ({
      sourceKey: requiredString(sourcePreferenceJson, "source_key"),
      enabled: requiredBoolean(sourcePreferenceJson, "enabled"),
      faviconUrl: resolveAssetUrl(optionalString(sourcePreferenceJson, "favicon_url")),
      hasEpisodes: requiredBoolean(sourcePreferenceJson, "has_episodes"),
    }));
  }

  // TODO: Validate
  /** Returns each plugin's favicon address by plugin key. The request does not need a signed-in account. */
  async fetchPluginKeyToFaviconUrl(): Promise<Map<string, string | null>> {
    const pluginFaviconsResponseText = await this.request("GET", apiUrl("/plugins/favicons"), "NONE");
    return new Map(
      arrayOfObjects(parseJsonArray(pluginFaviconsResponseText)).map((pluginFaviconJson) => [
        requiredString(pluginFaviconJson, "key"),
        resolveAssetUrl(optionalString(pluginFaviconJson, "favicon_url")),
      ]),
    );
  }

  // TODO: Validate
  async updateDefaultSourcePreferences(sourcePreferences: SourcePreference[]): Promise<void> {
    await this.request("PUT", apiUrl("/users/me/preferences"), "REQUIRED", {
      body: JSON.stringify({ source_preferences: sourcePreferencesJson(sourcePreferences) }),
    });
  }

  // TODO: Validate
  async runAutomaticRefresh(): Promise<AutomaticRefreshResult> {
    const automaticRefreshJson = await this.requestJson(
      "POST",
      apiUrl("/users/me/automatic-refresh", [["opens_channel_list", "true"]]),
      "REQUIRED",
    );
    return {
      refreshedChannels: requiredBoolean(automaticRefreshJson, "refreshed_channels"),
      changedEveryChannelsEpisodes: requiredBoolean(automaticRefreshJson, "changed_every_channels_episodes"),
      changedEpisodesChannelIds: arrayOfStrings(requiredArray(automaticRefreshJson, "changed_episodes_channel_ids")),
    };
  }

  // TODO: Validate
  async refreshAndShuffleAll(): Promise<void> {
    await this.request("POST", apiUrl("/users/me/refresh-and-shuffle-all"), "REQUIRED");
  }

  // TODO: Validate
  async fetchChannelList(
    guideScope: GuideScope,
    offset: number,
    limit: number,
    channelOrderSeed: number | null,
    filterOptions: JsonObject[] = [],
    titleId: string | null = null,
    runsAutomaticRefresh = false,
  ): Promise<ChannelListItem[]> {
    const minimumCount = guideScope === "PUBLIC" ? "1" : "0";
    const channelListQuery: [string, string][] = [
      ["scope", GUIDE_SCOPE_QUERY_VALUES[guideScope]],
      ["offset", String(offset)],
      ["limit", String(limit)],
      ["min_title_count", minimumCount],
      ["min_episode_count", minimumCount],
    ];
    if (channelOrderSeed !== null) channelListQuery.push(["random_seed", String(channelOrderSeed)]);
    channelListQuery.push(["sort_options", "[]"], ["filter_options", JSON.stringify(filterOptions)]);
    if (titleId !== null) channelListQuery.push(["title_id", titleId]);
    if (runsAutomaticRefresh) {
      channelListQuery.push(["runs_automatic_refresh", "true"], ["automatic_refresh_opens_channel_list", "true"]);
    }
    const authorizationMode: AuthorizationMode = guideScope === "PUBLIC" ? "OPTIONAL" : "REQUIRED";
    const channelListJson = await this.requestJson("GET", apiUrl("/channels", channelListQuery), authorizationMode);
    return arrayOfObjects(requiredArray(channelListJson, "data")).map((channelJson) => ({
      id: requiredString(channelJson, "id"),
      name: optionalString(channelJson, "name"),
      channelNumber: optionalNumber(channelJson, "channel_number"),
      defaultOrder: optionalString(channelJson, "default_order"),
      customName: optionalString(channelJson, "custom_name"),
      customChannelNumber: optionalNumber(channelJson, "custom_channel_number"),
      imageId: optionalString(channelJson, "image_id"),
      authorUsername: optionalString(channelJson, "username"),
    }));
  }

  // TODO: Validate
  /**
   * Returns the first page of each channel's episodes, in the order of the channel ids, or null for a channel the
   * server could not order. The server uses the signed-in user's stored episode seeds when no seeds are given.
   */
  async fetchVideosOfChannels(
    channelIds: string[],
    episodeSeeds: number[] | null,
  ): Promise<(GuideVideosPage | null)[]> {
    const channelsEpisodesQuery: [string, string][] = [
      ...channelIds.map((channelId): [string, string] => ["channel_ids", channelId]),
      ...(episodeSeeds ?? []).map((episodeSeed): [string, string] => ["episode_seeds", String(episodeSeed)]),
    ];
    const channelsEpisodesJson = await this.requestJson(
      "GET",
      apiUrl("/channels/episodes", channelsEpisodesQuery),
      "OPTIONAL",
    );
    const channelIdToEpisodesJson = requiredObject(channelsEpisodesJson, "episodes");
    return channelIds.map((channelId) => {
      const channelEpisodesJson = optionalObject(channelIdToEpisodesJson, channelId);
      return channelEpisodesJson === null
        ? null
        : { videos: guideVideos(channelEpisodesJson), hasMoreVideos: requiredBoolean(channelEpisodesJson, "has_more") };
    });
  }

  // TODO: Validate
  async fetchChannelVideos(
    channelId: string,
    episodeSeed: number | null,
    videoOffset = 0,
    videoLimit = 20,
  ): Promise<GuideVideosPage> {
    const channelVideosQuery: [string, string][] = [
      ["limit", String(videoLimit)],
      ["offset", String(videoOffset)],
    ];
    if (episodeSeed !== null) channelVideosQuery.push(["randomSeed", String(episodeSeed)]);
    channelVideosQuery.push(["userCurrentTime", localTimeWithOffset(new Date())]);
    const channelEpisodesJson = await this.requestJson(
      "GET",
      apiUrl(`/channels/${encodeURIComponent(channelId)}/default-order-episodes`, channelVideosQuery),
      "OPTIONAL",
    );
    return {
      videos: guideVideos(channelEpisodesJson),
      hasMoreVideos: requiredBoolean(channelEpisodesJson, "has_more"),
    };
  }

  // TODO: Validate
  /**
   * Returns a page of a channel's episodes in the given channel order instead of the channel's default order. The
   * server keeps this order apart from the default one, so the guide's episodes do not change.
   */
  async fetchChannelVideosInChannelOrder(
    channelId: string,
    channelOrderId: string,
    episodeSeed: number | null,
    videoOffset: number,
    videoLimit: number,
  ): Promise<GuideVideosPage> {
    const channelOrderVideosQuery: [string, string][] = [
      ["orderPresetId", channelOrderId],
      ["limit", String(videoLimit)],
      ["offset", String(videoOffset)],
    ];
    if (episodeSeed !== null) channelOrderVideosQuery.push(["randomSeed", String(episodeSeed)]);
    channelOrderVideosQuery.push(["userCurrentTime", localTimeWithOffset(new Date())]);
    const channelEpisodesJson = await this.requestJson(
      "GET",
      apiUrl(`/channels/${encodeURIComponent(channelId)}/episodes`, channelOrderVideosQuery),
      "OPTIONAL",
    );
    return {
      videos: guideVideos(channelEpisodesJson),
      hasMoreVideos: requiredBoolean(channelEpisodesJson, "has_more"),
    };
  }

  // TODO: Validate
  /** Returns the website's suggested channel orders. The request does not need a signed-in account. */
  async fetchFeaturedChannelOrders(): Promise<ChannelOrderChoice[]> {
    const featuredChannelOrdersResponseText = await this.request("GET", apiUrl("/channel-orders/featured"), "NONE");
    return arrayOfObjects(parseJsonArray(featuredChannelOrdersResponseText)).map(channelOrderChoiceFromJson);
  }

  // TODO: Validate
  /** Returns the channel orders the signed-in user saved, oldest first. */
  async fetchOwnedChannelOrders(): Promise<ChannelOrderChoice[]> {
    const ownedChannelOrdersJson = await this.requestJson(
      "GET",
      apiUrl("/channel-orders", [
        ["scope", "owned"],
        ["limit", String(OWNED_CHANNEL_ORDER_LIMIT)],
      ]),
      "REQUIRED",
    );
    return arrayOfObjects(requiredArray(ownedChannelOrdersJson, "data")).map(channelOrderChoiceFromJson);
  }

  // TODO: Validate
  async advanceChannelEpisodeSeeds(channelIds: string[]): Promise<void> {
    await this.request("POST", apiUrl("/users/me/episode-seeds/channels/advance"), "REQUIRED", {
      body: JSON.stringify({ channel_ids: channelIds }),
    });
  }

  // TODO: Validate
  async advanceEveryChannelEpisodeSeed(): Promise<void> {
    await this.request("POST", apiUrl("/users/me/episode-seeds/advance"), "REQUIRED");
  }

  // TODO: Validate
  async advanceChannelOrderSeed(): Promise<void> {
    await this.request("POST", apiUrl("/users/me/episode-seeds/channel-order/advance"), "REQUIRED");
  }

  // TODO: Validate
  async forgetStoredEpisodeOrders(channelIds: string[] | null): Promise<void> {
    await this.request("POST", apiUrl("/users/me/stored-episode-orders/forget"), "REQUIRED", {
      body: JSON.stringify({ channel_ids: channelIds }),
    });
  }

  // TODO: Validate
  async favoriteChannel(channelId: string): Promise<void> {
    await this.request("POST", apiUrl(`/channels/${encodeURIComponent(channelId)}/favorite`), "REQUIRED");
  }

  // TODO: Validate
  async unfavoriteChannel(channelId: string): Promise<void> {
    await this.request("DELETE", apiUrl(`/channels/${encodeURIComponent(channelId)}/favorite`), "REQUIRED");
  }

  // TODO: Validate
  async markEpisodeWatched(episodeId: string, completed: boolean, channelId: string): Promise<string> {
    const createdWatchJson = await this.requestJson(
      "POST",
      apiUrl(`/episodes/${encodeURIComponent(episodeId)}/watches`),
      "REQUIRED",
      {
        body: JSON.stringify({ watch_date: new Date().toISOString(), completed, channel_id: channelId }),
      },
    );
    return requiredString(createdWatchJson, "id");
  }

  // TODO: Validate
  async fetchIncompleteWatchId(episodeId: string): Promise<string | null> {
    const watchesResponseText = await this.request(
      "GET",
      apiUrl(`/episodes/${encodeURIComponent(episodeId)}/watches`),
      "REQUIRED",
    );
    const watchesJson = parseJsonArray(watchesResponseText);
    const incompleteWatchJson = arrayOfObjects(watchesJson).find((watchJson) => watchJson.completed !== true);
    return incompleteWatchJson === undefined ? null : requiredString(incompleteWatchJson, "id");
  }

  // TODO: Validate
  async completeWatch(watchId: string): Promise<void> {
    await this.request("PATCH", apiUrl(`/watches/${encodeURIComponent(watchId)}`), "REQUIRED", {
      body: JSON.stringify({ completed: true }),
    });
  }

  // TODO: Validate
  async deleteWatch(watchId: string): Promise<void> {
    await this.request("DELETE", apiUrl(`/watches/${encodeURIComponent(watchId)}`), "REQUIRED");
  }

  // TODO: Validate
  channelImageUrl(imageId: string): string {
    return apiUrl(`/channel-images/${encodeURIComponent(imageId)}/w300`);
  }

  // TODO: Validate
  private async requestJson(
    method: string,
    url: string,
    authorizationMode: AuthorizationMode,
    requestBody: { body: string; contentType?: string } | null = null,
  ): Promise<JsonObject> {
    const responseText = await this.request(method, url, authorizationMode, requestBody);
    const responseJson: unknown = JSON.parse(responseText);
    if (!isJsonObject(responseJson)) throw new SyntaxError(`${method} ${url} didn't answer with an object`);
    return responseJson;
  }

  // TODO: Validate
  private async request(
    method: string,
    url: string,
    authorizationMode: AuthorizationMode,
    requestBody: { body: string; contentType?: string } | null = null,
  ): Promise<string> {
    const accessToken = this.readAccessToken();
    if (authorizationMode === "REQUIRED" && !accessToken) throw new ApiException(401, "Not signed in");
    const sentAccessToken = accessToken && authorizationMode !== "NONE" ? accessToken : null;
    const body = requestBody?.body ?? null;
    const contentType = requestBody?.contentType ?? "application/json";
    const sourcePreferencesQuery = await this.localSourcePreferencesQuery();
    try {
      return await sendRequest(method, url, sentAccessToken, sourcePreferencesQuery, body, contentType);
    } catch (rejectedSignInError) {
      const isRetriedWithoutSignIn =
        rejectedSignInError instanceof ApiException &&
        rejectedSignInError.isSignInRejected &&
        authorizationMode === "OPTIONAL";
      if (!isRetriedWithoutSignIn) throw rejectedSignInError;
      return sendRequest(method, url, null, sourcePreferencesQuery, body, contentType);
    }
  }

  // TODO: Validate
  private async localSourcePreferencesQuery(): Promise<string | null> {
    const localSourcePreferences = this.readLocalSourcePreferences();
    return localSourcePreferences === null
      ? null
      : encodeSourcePreferencesQuery(JSON.stringify(sourcePreferencesJson(localSourcePreferences)));
  }
}

// TODO: Validate
/**
 * Return the source preferences JSON compressed with raw deflate and encoded as base64url without padding, the format
 * the API reads from the source_preferences query parameter. The plain JSON for every source is longer than
 * Cloudflare's 16 KB URL limit once URL-encoded; compressed it is about 3 KB.
 *
 * TODO: Warning: This docstring was AI generated.
 */
async function encodeSourcePreferencesQuery(sourcePreferencesJsonText: string): Promise<string> {
  const compressedStream = new Blob([sourcePreferencesJsonText])
    .stream()
    .pipeThrough(new CompressionStream("deflate-raw"));
  const compressedBytes = new Uint8Array(await new Response(compressedStream).arrayBuffer());
  let compressedBinaryString = "";
  for (const compressedByte of compressedBytes) compressedBinaryString += String.fromCharCode(compressedByte);
  return btoa(compressedBinaryString).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// TODO: Validate
function sourcePreferencesJson(sourcePreferences: SourcePreference[]): JsonObject[] {
  return sourcePreferences.map((sourcePreference) => ({
    source_key: sourcePreference.sourceKey,
    enabled: sourcePreference.enabled,
  }));
}

// TODO: Validate
async function sendRequest(
  method: string,
  url: string,
  sentAccessToken: string | null,
  sourcePreferencesQuery: string | null,
  body: string | null,
  contentType: string,
): Promise<string> {
  const requestHeaders: Record<string, string> = { Accept: "application/json" };
  if (sentAccessToken !== null) requestHeaders.Authorization = `Bearer ${sentAccessToken}`;
  if (body !== null) requestHeaders["Content-Type"] = contentType;
  // The preferences go in the URL rather than a header because Cloudflare's cache key is the URL. A header would let
  // the edge serve a response cached for other preferences.
  const sentUrl =
    sourcePreferencesQuery === null
      ? url
      : `${url}${url.includes("?") ? "&" : "?"}source_preferences=${sourcePreferencesQuery}`;
  const response = await fetch(sentUrl, {
    method,
    headers: requestHeaders,
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  });
  const responseText = await response.text();
  if (!response.ok) {
    const responseErrorDetail = errorDetail(responseText);
    const isSignInRejected =
      sentAccessToken !== null &&
      (response.status === 401 ||
        (response.status === 403 && responseErrorDetail === "Could not validate credentials"));
    throw new ApiException(
      response.status,
      responseErrorDetail ?? `${method} ${url} failed: ${response.status}`,
      isSignInRejected,
    );
  }
  return responseText;
}

// TODO: Validate
function errorDetail(responseText: string): string | null {
  let responseJson: unknown;
  try {
    responseJson = JSON.parse(responseText);
  } catch {
    return null;
  }
  if (!isJsonObject(responseJson)) return null;
  const detail = responseJson.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && isJsonObject(detail[0])) return optionalString(detail[0], "msg");
  return null;
}

// TODO: Validate
function secretVaultFromJson(secretVaultJson: unknown): SecretVault {
  if (!isJsonObject(secretVaultJson)) throw new SyntaxError("The server didn't answer with the encrypted secrets");
  return {
    key_derivation_iterations: requiredNumber(secretVaultJson, "key_derivation_iterations"),
    key_derivation_salt: requiredString(secretVaultJson, "key_derivation_salt"),
    password_wrapped_secrets_key: requiredString(secretVaultJson, "password_wrapped_secrets_key"),
    encrypted_secrets: requiredString(secretVaultJson, "encrypted_secrets"),
    revision: requiredNumber(secretVaultJson, "revision"),
  };
}

// TODO: Validate
function channelOrderChoiceFromJson(channelOrderJson: JsonObject): ChannelOrderChoice {
  return {
    id: requiredString(channelOrderJson, "id"),
    name: optionalString(channelOrderJson, "name"),
    icon: optionalString(channelOrderJson, "icon"),
  };
}

// TODO: Validate
function parseJsonArray(responseText: string): unknown[] {
  const responseJson: unknown = JSON.parse(responseText);
  if (!Array.isArray(responseJson)) throw new SyntaxError("The server didn't answer with a list");
  return responseJson;
}

// TODO: Validate
function apiUrl(path: string, query: [string, string][] = []): string {
  const queryString = new URLSearchParams(query).toString();
  return `${API_ORIGIN}/api/v1${path}${queryString.length === 0 ? "" : `?${queryString}`}`;
}

// TODO: Validate
function guideVideos(channelEpisodesJson: JsonObject): GuideVideo[] {
  const episodesJson = arrayOfObjects(requiredArray(channelEpisodesJson, "episodes"));
  const seasonIdToSeasonJson = requiredObject(channelEpisodesJson, "seasons");
  const titleIdToTitleJson = requiredObject(channelEpisodesJson, "titles");
  const sourceIdToSourceJson = requiredObject(channelEpisodesJson, "sources");
  const pluginIdToPluginJson = requiredObject(channelEpisodesJson, "plugins");
  return episodesJson.map((episodeJson) =>
    guideVideo(episodeJson, seasonIdToSeasonJson, titleIdToTitleJson, sourceIdToSourceJson, pluginIdToPluginJson),
  );
}

// TODO: Validate
function guideVideo(
  episodeJson: JsonObject,
  seasonIdToSeasonJson: JsonObject,
  titleIdToTitleJson: JsonObject,
  sourceIdToSourceJson: JsonObject,
  pluginIdToPluginJson: JsonObject,
): GuideVideo {
  const seasonJson = requiredObject(seasonIdToSeasonJson, requiredString(episodeJson, "season_id"));
  const titleJson = requiredObject(titleIdToTitleJson, requiredString(seasonJson, "title_id"));
  // An episode that plays the user's custom media says so with a source of its own. Every other episode's source is
  // its title's source.
  const sourceId = optionalString(episodeJson, "source_id") ?? requiredString(titleJson, "source_id");
  const sourceJson = requiredObject(sourceIdToSourceJson, sourceId);
  const sourcePluginId = optionalString(sourceJson, "plugin_id");
  const pluginJson = sourcePluginId === null ? null : optionalObject(pluginIdToPluginJson, sourcePluginId);
  const pluginKey = pluginJson === null ? null : optionalString(pluginJson, "key");
  const isInternetArchiveVideo = pluginKey === INTERNET_ARCHIVE_PLUGIN_KEY;
  // Internet Archive titles show their season and episode whatever their media type, so they never show Movie.
  const isMovie = optionalString(titleJson, "media_type") === "Movie" && !isInternetArchiveVideo;
  const internetArchiveUploader = isInternetArchiveVideo
    ? uploaderFromInternetArchiveTitleUrl(optionalString(titleJson, "url"))
    : null;
  // An uploader title is named after its uploader, which says nothing about the episode.
  const ownTitleName =
    internetArchiveUploader === null
      ? optionalString(titleJson, "name")
      : titleNameUnlessOnlyUploader(optionalString(titleJson, "name"), internetArchiveUploader);
  const episodeTitleVersions = episodeTitleVersionsFromJson(episodeJson, isMovie, ownTitleName);
  if (episodeTitleVersions !== null && internetArchiveUploader !== null) {
    episodeTitleVersions.sourceTitles.titleName = titleNameUnlessOnlyUploader(
      episodeTitleVersions.sourceTitles.titleName,
      internetArchiveUploader,
    );
  }
  // A linked episode shows TMDB's titles by default. An episode that is not linked keeps its own titles in its main
  // fields.
  const tmdbOrOwnTitleName =
    episodeTitleVersions === null ? ownTitleName : (episodeTitleVersions.tmdbTitles.titleName ?? ownTitleName);
  const internetArchiveUploaderTitleAndLabel =
    internetArchiveUploader === null
      ? null
      : internetArchiveUploaderTitleAndEpisodeLabel(
          tmdbOrOwnTitleName,
          episodeTitleVersions === null
            ? optionalString(episodeJson, "name")
            : episodeTitleVersions.tmdbTitles.episodeName,
        );
  const tmdbOrOwnEpisodeLabel =
    internetArchiveUploaderTitleAndLabel !== null
      ? internetArchiveUploaderTitleAndLabel.episodeLabel
      : episodeTitleVersions === null
        ? formatEpisodeLabel(
            isMovie,
            optionalNumber(seasonJson, "season_number"),
            optionalNumber(episodeJson, "episode_number"),
            optionalString(episodeJson, "name"),
          )
        : formatEpisodeLabel(
            isMovie,
            episodeTitleVersions.tmdbTitles.seasonNumber,
            episodeTitleVersions.tmdbTitles.episodeNumber,
            episodeTitleVersions.tmdbTitles.episodeName,
          );
  return {
    episodeId: requiredString(episodeJson, "id"),
    title: internetArchiveUploaderTitleAndLabel?.titleName ?? tmdbOrOwnTitleName,
    subtitle: tmdbOrOwnEpisodeLabel,
    url: optionalString(episodeJson, "url"),
    durationSeconds: optionalNumber(episodeJson, "duration"),
    airDate: optionalString(episodeJson, "air_date"),
    thumbnailUrl: resolveAssetUrl(videoThumbnailUrl(episodeJson)),
    faviconUrl: resolveAssetUrl(optionalString(sourceJson, "favicon_url")),
    sourceKey: optionalString(sourceJson, "key") ?? "",
    pluginKey,
    watched: episodeJson.watch_date !== undefined && episodeJson.watch_date !== null,
    watchCompleted: episodeJson.completed === true,
    watchId: optionalString(episodeJson, "episode_watch_id"),
    titleId: requiredString(seasonJson, "title_id"),
    description: optionalString(episodeJson, "description"),
    episodeTitleVersions,
    // For an episode that is not linked, the backend's source_* fields are the episode's own values.
    unlinkedEpisodeTitles:
      episodeTitleVersions === null
        ? {
            titleName: ownTitleName,
            seasonNumber: optionalNumber(seasonJson, "season_number"),
            seasonName: optionalString(seasonJson, "name"),
            episodeNumber: optionalNumber(episodeJson, "episode_number"),
            episodeName: optionalString(episodeJson, "name"),
            durationSeconds: optionalNumber(episodeJson, "duration"),
            airDate: optionalString(episodeJson, "air_date"),
          }
        : null,
    isMovie,
    isYouTubeChannelVideo: pluginKey === "YouTube" && optionalString(titleJson, "media_type") === "YouTube Channel",
    isInternetArchiveUploaderVideo: internetArchiveUploader !== null,
  };
}

const INTERNET_ARCHIVE_PLUGIN_KEY = "Internet Archive";

// TODO: Validate
/**
 * Returns the uploader an Internet Archive uploader title holds the uploads of, or null when the title is not an
 * uploader's uploads. Only an uploader title's URL is a search for uploader:"<uploader>", which the backend's
 * InternetArchiveBase.title_url builds.
 */
function uploaderFromInternetArchiveTitleUrl(internetArchiveTitleUrl: string | null): string | null {
  if (internetArchiveTitleUrl === null) return null;
  let internetArchiveSearchQuery: string | null;
  try {
    internetArchiveSearchQuery = new URL(internetArchiveTitleUrl).searchParams.get("query");
  } catch {
    return null;
  }
  return internetArchiveSearchQuery?.match(/^uploader:"(?<uploader>.*)"$/)?.groups?.uploader ?? null;
}

// TODO: Validate
/** Returns the title name, or null when the name is only the uploader. Case and surrounding spaces are ignored. */
function titleNameUnlessOnlyUploader(titleName: string | null, uploader: string): string | null {
  if (titleName === null) return null;
  return titleName.trim().toLowerCase() === uploader.trim().toLowerCase() ? null : titleName;
}

// TODO: Validate
/**
 * Returns TMDB's and the source website's titles of an episode, or null when the episode is not linked to TMDB. An
 * episode that is not linked has its own id in tmdb_record_episode_id.
 */
function episodeTitleVersionsFromJson(
  episodeJson: JsonObject,
  isMovie: boolean,
  ownTitleName: string | null,
): EpisodeTitleVersions | null {
  const tmdbRecordEpisodeId = optionalString(episodeJson, "tmdb_record_episode_id");
  if (tmdbRecordEpisodeId === null || tmdbRecordEpisodeId === requiredString(episodeJson, "id")) return null;
  return {
    isMovie,
    tmdbTitles: {
      titleName: optionalString(episodeJson, "tmdb_title_name"),
      seasonNumber: optionalNumber(episodeJson, "tmdb_season_number"),
      seasonName: optionalString(episodeJson, "tmdb_season_name"),
      episodeNumber: optionalNumber(episodeJson, "tmdb_episode_number"),
      episodeName: optionalString(episodeJson, "name"),
      durationSeconds: optionalNumber(episodeJson, "duration"),
      airDate: optionalString(episodeJson, "air_date"),
    },
    sourceTitles: {
      titleName: optionalString(episodeJson, "source_title_name") ?? ownTitleName,
      seasonNumber: optionalNumber(episodeJson, "source_season_number"),
      seasonName: optionalString(episodeJson, "source_season_name"),
      episodeNumber: optionalNumber(episodeJson, "source_episode_number"),
      episodeName: optionalString(episodeJson, "source_name"),
      durationSeconds: optionalNumber(episodeJson, "source_duration"),
      airDate: optionalString(episodeJson, "source_air_date"),
    },
  };
}

// TODO: Validate
function videoThumbnailUrl(episodeJson: JsonObject): string | null {
  const imagesJson = episodeJson.images;
  if (!Array.isArray(imagesJson)) return null;
  const imageObjects = imagesJson.filter(isJsonObject);
  for (const imageKind of ["still", "backdrop", "poster"]) {
    const imageJson = imageObjects.find((imageObject) => optionalString(imageObject, "kind") === imageKind);
    if (imageJson === undefined) continue;
    const imageUrlsJson = optionalObject(imageJson, "urls");
    if (imageUrlsJson === null) continue;
    for (const imageSize of ["w300", "w780", "original"]) {
      const sizedImageUrl = optionalString(imageUrlsJson, imageSize);
      if (sizedImageUrl !== null) return sizedImageUrl;
    }
    return null;
  }
  return null;
}

// TODO: Validate
function resolveAssetUrl(assetUrl: string | null): string | null {
  if (assetUrl === null) return null;
  try {
    // The website serves the files under /assets/, such as the custom media source's icon. The API serves every other
    // relative path.
    const assetOrigin = assetUrl.startsWith(WEBSITE_ASSETS_PATH) ? WEBSITE_ORIGIN : API_ORIGIN;
    return new URL(assetUrl, `${assetOrigin}/`).toString();
  } catch {
    return assetUrl;
  }
}

// TODO: Validate
function twoDigits(timePart: number): string {
  return String(timePart).padStart(2, "0");
}

// TODO: Validate
export function localTimeWithOffset(localTime: Date): string {
  const offsetMinutesEastOfUtc = -localTime.getTimezoneOffset();
  const localDateAndTime =
    `${localTime.getFullYear()}-${twoDigits(localTime.getMonth() + 1)}-${twoDigits(localTime.getDate())}` +
    `T${twoDigits(localTime.getHours())}:${twoDigits(localTime.getMinutes())}:${twoDigits(localTime.getSeconds())}`;
  // The Android app formats the time with the "XXX" pattern, which writes a zero offset as "Z" instead of "+00:00".
  if (offsetMinutesEastOfUtc === 0) return `${localDateAndTime}Z`;
  const offsetSign = offsetMinutesEastOfUtc >= 0 ? "+" : "-";
  const absoluteOffsetMinutes = Math.abs(offsetMinutesEastOfUtc);
  return (
    localDateAndTime +
    `${offsetSign}${twoDigits(Math.floor(absoluteOffsetMinutes / 60))}:${twoDigits(absoluteOffsetMinutes % 60)}`
  );
}
