// TODO: Validate
import { describe, expect, it } from "vitest";
import {
  customMediaFileUrl,
  customMediaPlayerPageUrl,
  customMediaSite,
  matchingCustomMediaSignIn,
  pageAddressWithoutSignIn,
} from "../../src/streamingsites/custom-media";
import { streamingSiteForPage } from "../../src/streamingsites/streaming-site";

const FILE_PATH = "/TV%20Shows/Some%20Show!%20(2026)/Some.Show.S01E06.mkv";
const PLAIN_FILE_PATH = "/TV Shows/Some Show! (2026)/Some.Show.S01E06.mkv";

describe("custom media", () => {
  it("opens a file's plain link encoded, with the player page ending, and keeps the user name and password", () => {
    expect(customMediaPlayerPageUrl(`https://viewer:p;a%s@files.example.com${PLAIN_FILE_PATH}`, [])).toBe(
      `https://viewer:p%3Ba%25s@files.example.com${FILE_PATH}/stream-channeler-player`,
    );
  });

  it("encodes a question mark, hash, and percent sign of a file name instead of reading them as part of the link", () => {
    expect(customMediaPlayerPageUrl("https://files.example.com/[BD] Show #1? 100%.mkv", [])).toBe(
      "https://files.example.com/%5BBD%5D%20Show%20%231%3F%20100%25.mkv/stream-channeler-player",
    );
  });

  it("does not open a path that is not an https link", () => {
    expect(customMediaPlayerPageUrl("D:\\TV Shows\\Some.Show.S01E06.mkv", [])).toBeNull();
    expect(customMediaPlayerPageUrl("/mnt/media/Some.Show.S01E06.mkv", [])).toBeNull();
    expect(customMediaPlayerPageUrl(`http://files.example.com${FILE_PATH}`, [])).toBeNull();
  });

  it("signs in with the saved sign-in whose web address prefix is the longest one the plain path starts with", () => {
    const customMediaSignIns = [
      { web_address_prefix: "https://files.example.com/", username: "everyone", password: "shared" },
      { web_address_prefix: "https://files.example.com/TV Shows/", username: "some one", password: "p@ss:w/rd ü" },
      { web_address_prefix: "https://other.example.com/", username: "other", password: "other" },
    ];
    expect(customMediaPlayerPageUrl(`https://files.example.com${PLAIN_FILE_PATH}`, customMediaSignIns)).toBe(
      `https://some%20one:p%40ss%3Aw%2Frd%20%C3%BC@files.example.com${FILE_PATH}/stream-channeler-player`,
    );
    expect(customMediaPlayerPageUrl("https://files.example.com/Movies/Movie.mkv", customMediaSignIns)).toBe(
      "https://everyone:shared@files.example.com/Movies/Movie.mkv/stream-channeler-player",
    );
  });

  it("keeps the user name and password written in the path when no saved sign-in matches", () => {
    const customMediaSignIns = [
      { web_address_prefix: "https://other.example.com/", username: "other", password: "other" },
    ];
    expect(matchingCustomMediaSignIn(`https://files.example.com${PLAIN_FILE_PATH}`, customMediaSignIns)).toBeNull();
    expect(
      customMediaPlayerPageUrl(`https://viewer:secret@files.example.com${PLAIN_FILE_PATH}`, customMediaSignIns),
    ).toBe(`https://viewer:secret@files.example.com${FILE_PATH}/stream-channeler-player`);
  });

  it("does not send a saved sign-in to another server whose address starts with the sign-in's web address", () => {
    const customMediaSignIns = [
      { web_address_prefix: "https://files.example.com", username: "someone", password: "saved-password" },
    ];
    expect(customMediaPlayerPageUrl("https://files.example.com/Movie.mkv", customMediaSignIns)).toBe(
      "https://someone:saved-password@files.example.com/Movie.mkv/stream-channeler-player",
    );
    for (const pathOnAnotherServer of [
      "https://files.example.com.other.example/Movie.mkv",
      "https://files.example.com@other.example/Movie.mkv",
      "https://files.example.com:password@other.example/Movie.mkv",
      "https://files.example.com:8443/Movie.mkv",
      "https://files.example.com\\@other.example/Movie.mkv",
      "https://files.example.com?@other.example/Movie.mkv",
    ]) {
      expect(matchingCustomMediaSignIn(pathOnAnotherServer, customMediaSignIns)).toBeNull();
      expect(customMediaPlayerPageUrl(pathOnAnotherServer, customMediaSignIns) ?? "").not.toContain("saved-password");
    }
  });

  it("percent-encodes a percent sign, hash, question mark, and plus sign of the saved sign-in", () => {
    const customMediaSignIns = [
      { web_address_prefix: "https://files.example.com/", username: "a+b", password: "100%41#?&" },
    ];
    const playerPageUrl = customMediaPlayerPageUrl("https://files.example.com/Movie.mkv", customMediaSignIns);
    expect(playerPageUrl).toBe("https://a%2Bb:100%2541%23%3F%26@files.example.com/Movie.mkv/stream-channeler-player");
    expect(decodeURIComponent(new URL(playerPageUrl ?? "").password)).toBe("100%41#?&");
  });

  it("replaces the user name and password written in the path with the matching saved sign-in", () => {
    const customMediaSignIns = [
      { web_address_prefix: "https://viewer:old@files.example.com/", username: "someone", password: "new" },
    ];
    expect(customMediaPlayerPageUrl("https://viewer:old@files.example.com/Movie.mkv", customMediaSignIns)).toBe(
      "https://someone:new@files.example.com/Movie.mkv/stream-channeler-player",
    );
  });

  it("does not open a path with another scheme even when a saved sign-in matches it", () => {
    const customMediaSignIns = [{ web_address_prefix: "", username: "someone", password: "secret" }];
    expect(customMediaPlayerPageUrl("javascript:alert(document.cookie)", customMediaSignIns)).toBeNull();
    expect(customMediaPlayerPageUrl("data:text/html,<script>alert(1)</script>", customMediaSignIns)).toBeNull();
    expect(customMediaPlayerPageUrl("file:///C:/Videos/Movie.mkv", customMediaSignIns)).toBeNull();
  });

  it("shows a player page's address without the user name and password", () => {
    expect(
      pageAddressWithoutSignIn(new URL(`https://viewer:secret@files.example.com${FILE_PATH}/stream-channeler-player`)),
    ).toBe(`https://files.example.com${FILE_PATH}/stream-channeler-player`);
  });

  it("plays the file the player page was opened for, without the user name and password", () => {
    const playerPageUrl = new URL(`https://viewer:secret@files.example.com${FILE_PATH}/stream-channeler-player`);
    expect(customMediaFileUrl(playerPageUrl)).toBe(`https://files.example.com${FILE_PATH}`);
    expect(streamingSiteForPage(playerPageUrl)).toBe(customMediaSite);
  });

  it("leaves the other pages of a host alone", () => {
    expect(customMediaFileUrl(new URL(`https://files.example.com${FILE_PATH}`))).toBeNull();
    expect(customMediaFileUrl(new URL("https://files.example.com/stream-channeler-player"))).toBeNull();
    expect(streamingSiteForPage(new URL(`https://files.example.com${FILE_PATH}`))).toBeNull();
  });
});
