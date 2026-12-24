// TODO: Validate
import { describe, expect, it } from "vitest";
import { customMediaFileUrl, customMediaPlayerPageUrl, customMediaSite } from "../../src/streamingsites/custom-media";
import { streamingSiteForPage } from "../../src/streamingsites/streaming-site";

const FILE_PATH = "/TV%20Shows/Some%20Show!%20(2026)/Some.Show.S01E06.mkv";
const PLAIN_FILE_PATH = "/TV Shows/Some Show! (2026)/Some.Show.S01E06.mkv";

describe("custom media", () => {
  it("opens a file's plain link encoded, with the player page ending, and keeps the user name and password", () => {
    expect(customMediaPlayerPageUrl(`https://viewer:p;a%s@files.example.com${PLAIN_FILE_PATH}`)).toBe(
      `https://viewer:p%3Ba%25s@files.example.com${FILE_PATH}/stream-channeler-player`,
    );
  });

  it("encodes a question mark, hash, and percent sign of a file name instead of reading them as part of the link", () => {
    expect(customMediaPlayerPageUrl("https://files.example.com/[BD] Show #1? 100%.mkv")).toBe(
      "https://files.example.com/%5BBD%5D%20Show%20%231%3F%20100%25.mkv/stream-channeler-player",
    );
  });

  it("does not open a path that is not an https link", () => {
    expect(customMediaPlayerPageUrl("D:\\TV Shows\\Some.Show.S01E06.mkv")).toBeNull();
    expect(customMediaPlayerPageUrl("/mnt/media/Some.Show.S01E06.mkv")).toBeNull();
    expect(customMediaPlayerPageUrl(`http://files.example.com${FILE_PATH}`)).toBeNull();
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
