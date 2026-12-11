// TODO: Validate
import { describe, expect, it } from "vitest";
import type { GuideVideo } from "../../src/data/models";
import { googleDriveDirectStreamUrl, googleDriveFileId, googleDriveSite } from "../../src/streamingsites/google-drive";
import { findStreamingSite, streamingSiteForHost } from "../../src/streamingsites/streaming-site";

const DRIVE_FILE_ID = "1_glWvMmmNzkQe2Dv3oFDmFrYMRL_gCMd";

// TODO: Validate
function googleDriveVideo(videoUrl: string): GuideVideo {
  return {
    episodeId: "episode",
    title: "Title",
    subtitle: "",
    url: videoUrl,
    durationSeconds: null,
    airDate: null,
    thumbnailUrl: null,
    faviconUrl: null,
    sourceKey: "Google Drive",
    pluginKey: "Google Drive",
    watched: false,
    watchCompleted: false,
    watchId: null,
    titleId: null,
    description: null,
    episodeTitleVersions: null,
    unlinkedEpisodeTitles: null,
    isMovie: false,
    isYouTubeChannelVideo: false,
    isInternetArchiveUploaderVideo: false,
  };
}

describe("Google Drive", () => {
  it("reads the file ID from the address the website stores for an episode", () => {
    expect(googleDriveFileId(new URL(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`))).toBe(DRIVE_FILE_ID);
    expect(googleDriveFileId(new URL(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view?usp=sharing`))).toBe(
      DRIVE_FILE_ID,
    );
  });

  it("does not read a file ID from other Google Drive pages or other hosts", () => {
    expect(googleDriveFileId(new URL(`https://drive.google.com/drive/folders/${DRIVE_FILE_ID}`))).toBeNull();
    expect(googleDriveFileId(new URL(`https://youtube.googleapis.com/file/d/${DRIVE_FILE_ID}/view`))).toBeNull();
  });

  it("streams the original file from drive.usercontent.google.com without the virus scan warning", () => {
    expect(googleDriveDirectStreamUrl(DRIVE_FILE_ID)).toBe(
      `https://drive.usercontent.google.com/download?id=${DRIVE_FILE_ID}&export=download&confirm=t`,
    );
  });

  it("is the site for its episodes and for the frame that holds Google Drive's own player", () => {
    expect(findStreamingSite(googleDriveVideo(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`))).toBe(
      googleDriveSite,
    );
    expect(streamingSiteForHost("drive.google.com")).toBe(googleDriveSite);
    expect(streamingSiteForHost("youtube.googleapis.com")).toBe(googleDriveSite);
    expect(streamingSiteForHost("docs.google.com")).toBeNull();
  });
});
