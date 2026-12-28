// TODO: Validate
import { detailPanelEpisodeTitleLines } from "../../data/episode-titles";
import type { EpisodeTitleChoice, GuideChannel, GuideVideo } from "../../data/models";
import type { ImageLoader } from "../common/image-loader";
import type { RemoteAction } from "../common/remote-input";
import { actionButton, setShown, textLabel } from "../common/ui";
import { formatVideoDuration } from "./guide-time-formatting";
import { writeTitleLine } from "./title-line-element";

// TODO: Validate
export interface ChannelBrowseListener {
  onBrowsedVideoChosen(channel: GuideChannel, video: GuideVideo): void;
  onBrowsedVideoMenuRequested(channel: GuideChannel, video: GuideVideo): void;
  onBrowsedVideosNearEnd(channel: GuideChannel): void;
  onBrowsedChannelShuffleEpisodesChosen(channel: GuideChannel): void;
  onBrowsedChannelReorderEpisodesChosen(channel: GuideChannel): void;
  onBrowsedChannelRefreshEpisodesChosen(channel: GuideChannel): void;
  onChannelBrowseClosed(): void;
}

// TODO: Validate
/** How many episodes are kept loaded past the focused row. This is the size of one page of episodes. */
const EXTRA_LOADED_EPISODE_COUNT = 512;

// TODO: Validate
/**
 * A full screen list of a channel's loaded episodes, shown over the guide like a TV app's episode list. Each row has
 * the episode's place in the channel, its still, its titles, and its description. Choosing a row plays it, holding
 * select or pressing menu opens its menu, and a page of episodes is kept loaded past the focused row.
 *
 * TODO: Warning: This docstring was AI generated.
 */
export class ChannelBrowseView {
  readonly rootElement: HTMLDivElement;
  private readonly channelNameText: HTMLElement;
  private readonly channelAuthorText: HTMLElement;
  private readonly channelOrderText: HTMLElement;
  private readonly shuffleEpisodesButton: HTMLButtonElement;
  private readonly reorderEpisodesButton: HTMLButtonElement;
  private readonly refreshEpisodesButton: HTMLButtonElement;
  private readonly episodeRowsList: HTMLDivElement;
  private shownChannelValue: GuideChannel | null = null;
  private shownVideos: GuideVideo[] = [];

  // TODO: Validate
  constructor(
    private readonly imageLoader: ImageLoader,
    private readonly listener: ChannelBrowseListener,
  ) {
    this.rootElement = document.createElement("div");
    this.rootElement.className = "channel-browse";
    this.rootElement.hidden = true;
    this.channelNameText = textLabel("", "channel-browse-name");
    this.channelAuthorText = textLabel("", "channel-browse-author");
    this.channelOrderText = textLabel("", "channel-browse-order");
    this.channelOrderText.hidden = true;
    this.shuffleEpisodesButton = actionButton("Shuffle Episodes", () => {
      if (this.shownChannelValue !== null) this.listener.onBrowsedChannelShuffleEpisodesChosen(this.shownChannelValue);
    });
    this.reorderEpisodesButton = actionButton("Reorder Episodes", () => {
      if (this.shownChannelValue !== null) this.listener.onBrowsedChannelReorderEpisodesChosen(this.shownChannelValue);
    });
    this.refreshEpisodesButton = actionButton("Refresh Episodes", () => {
      if (this.shownChannelValue !== null) this.listener.onBrowsedChannelRefreshEpisodesChosen(this.shownChannelValue);
    });
    const channelActionButtonRow = document.createElement("div");
    channelActionButtonRow.className = "channel-browse-actions";
    channelActionButtonRow.append(this.shuffleEpisodesButton, this.refreshEpisodesButton, this.reorderEpisodesButton);
    this.episodeRowsList = document.createElement("div");
    this.episodeRowsList.className = "channel-browse-list";
    this.rootElement.append(
      this.channelNameText,
      this.channelAuthorText,
      this.channelOrderText,
      channelActionButtonRow,
      this.episodeRowsList,
    );
  }

  // TODO: Validate
  get shownChannel(): GuideChannel | null {
    return this.shownChannelValue;
  }

  // TODO: Validate
  show(channel: GuideChannel, shownEpisodeTitleChoice: EpisodeTitleChoice, showsRefreshEpisodesButton: boolean): void {
    this.shownChannelValue = null;
    this.showChannelOrderLabel(null);
    // Refreshing a channel's episodes needs an account, like the guide's channel menu.
    setShown(this.refreshEpisodesButton, showsRefreshEpisodesButton);
    this.shownVideos = [];
    this.episodeRowsList.replaceChildren();
    this.rootElement.hidden = false;
    this.showChannel(channel, shownEpisodeTitleChoice);
    this.episodeRowsList.scrollTop = 0;
    this.focusRow(0);
  }

  // TODO: Validate
  hide(): void {
    this.rootElement.hidden = true;
    this.showChannelOrderLabel(null);
    this.shownChannelValue = null;
    this.shownVideos = [];
    this.episodeRowsList.replaceChildren();
  }

  // TODO: Validate
  /** Shows which channel order the episodes are in, or hides the line while they are in the channel's default order. */
  showChannelOrderLabel(channelOrderLabel: string | null): void {
    this.channelOrderText.textContent = channelOrderLabel === null ? "" : `In ${channelOrderLabel} order`;
    setShown(this.channelOrderText, channelOrderLabel !== null);
  }

  // TODO: Validate
  /** Shows the channel's latest videos, such as a newly loaded page or a new order, in place of the shown ones. */
  showChannel(channel: GuideChannel, shownEpisodeTitleChoice: EpisodeTitleChoice): void {
    const previousVideos = this.shownVideos;
    const focusedEpisodeId = this.focusedVideo()?.episodeId ?? null;
    this.shownChannelValue = channel;
    this.shownVideos = channel.videos;
    this.channelNameText.textContent = channel.name ?? "Untitled channel";
    // The guide's detail panel names a channel's maker the same way.
    this.channelAuthorText.textContent = channel.authorUsername === null ? "" : `by ${channel.authorUsername}`;
    const onlyAppendedVideos =
      channel.videos.length >= previousVideos.length &&
      previousVideos.every((previousVideo, videoIndex) => channel.videos[videoIndex] === previousVideo);
    if (onlyAppendedVideos) {
      this.episodeRowsList.append(
        ...channel.videos
          .slice(previousVideos.length)
          .map((video, appendedVideoIndex) =>
            this.episodeRow(video, previousVideos.length + appendedVideoIndex, shownEpisodeTitleChoice),
          ),
      );
      return;
    }
    this.episodeRowsList.replaceChildren(
      ...channel.videos.map((video, videoIndex) => this.episodeRow(video, videoIndex, shownEpisodeTitleChoice)),
    );
    if (focusedEpisodeId === null) return;
    const refocusedRowIndex = channel.videos.findIndex((video) => video.episodeId === focusedEpisodeId);
    this.focusRow(Math.max(refocusedRowIndex, 0));
  }

  // TODO: Validate
  handleRemoteAction(remoteAction: RemoteAction): boolean {
    const focusedChannelActionButton = this.focusedChannelActionButton();
    if (focusedChannelActionButton !== null) return this.handleChannelActionButtonRemoteAction(remoteAction);
    const focusedRowIndex = this.focusedRowIndex() ?? 0;
    switch (remoteAction) {
      case "up":
        // Up from the first row focuses the channel's buttons above the rows.
        if (focusedRowIndex === 0) {
          this.shuffleEpisodesButton.focus();
          return true;
        }
        this.focusRow(focusedRowIndex - 1);
        return true;
      case "down":
        this.focusRow(focusedRowIndex + 1);
        return true;
      case "left":
      case "pageUp":
        this.focusRow(focusedRowIndex - this.visibleRowCount());
        return true;
      case "right":
      case "pageDown":
        this.focusRow(focusedRowIndex + this.visibleRowCount());
        return true;
      case "home":
        this.focusRow(0);
        return true;
      case "end":
        this.focusRow(this.shownVideos.length - 1);
        return true;
      case "select": {
        const channel = this.shownChannelValue;
        const focusedVideo = this.focusedVideo();
        if (channel !== null && focusedVideo !== null) this.listener.onBrowsedVideoChosen(channel, focusedVideo);
        return true;
      }
      case "selectHeld":
      case "menu": {
        const channel = this.shownChannelValue;
        const focusedVideo = this.focusedVideo();
        if (channel !== null && focusedVideo !== null) this.listener.onBrowsedVideoMenuRequested(channel, focusedVideo);
        return true;
      }
      case "back":
        this.listener.onChannelBrowseClosed();
        return true;
      default:
        return true;
    }
  }

  // TODO: Validate
  /**
   * Moves between the channel's buttons with left and right, presses the focused one with select, and goes down to
   * the first row.
   *
   * TODO: Warning: This docstring was AI generated.
   */
  private handleChannelActionButtonRemoteAction(remoteAction: RemoteAction): boolean {
    const shownChannelActionButtons = this.shownChannelActionButtons();
    const focusedChannelActionButtonIndex = shownChannelActionButtons.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    switch (remoteAction) {
      case "left":
        shownChannelActionButtons[Math.max(focusedChannelActionButtonIndex - 1, 0)]?.focus();
        return true;
      case "right":
        shownChannelActionButtons[
          Math.min(focusedChannelActionButtonIndex + 1, shownChannelActionButtons.length - 1)
        ]?.focus();
        return true;
      case "down":
        this.focusRow(0);
        return true;
      case "select":
        shownChannelActionButtons[focusedChannelActionButtonIndex]?.click();
        return true;
      case "back":
        this.listener.onChannelBrowseClosed();
        return true;
      default:
        return true;
    }
  }

  // TODO: Validate
  private shownChannelActionButtons(): HTMLButtonElement[] {
    return [this.shuffleEpisodesButton, this.refreshEpisodesButton, this.reorderEpisodesButton].filter(
      (channelActionButton) => !channelActionButton.hidden,
    );
  }

  // TODO: Validate
  private focusedChannelActionButton(): HTMLButtonElement | null {
    return (
      this.shownChannelActionButtons().find((channelActionButton) => channelActionButton === document.activeElement) ??
      null
    );
  }

  // TODO: Validate
  private episodeRow(
    video: GuideVideo,
    videoIndex: number,
    shownEpisodeTitleChoice: EpisodeTitleChoice,
  ): HTMLButtonElement {
    const episodeRowTitles = detailPanelEpisodeTitleLines(video, shownEpisodeTitleChoice);
    const episodeRow = document.createElement("button");
    episodeRow.type = "button";
    episodeRow.className = video.watched ? "channel-browse-row watched" : "channel-browse-row";
    const channelPositionText = textLabel(String(videoIndex + 1), "channel-browse-position");
    const thumbnailFrame = document.createElement("div");
    thumbnailFrame.className = "channel-browse-thumbnail";
    const thumbnailImage = document.createElement("img");
    thumbnailImage.alt = "";
    thumbnailImage.loading = "lazy";
    thumbnailImage.referrerPolicy = "no-referrer";
    this.imageLoader.loadInto(thumbnailImage, video.thumbnailUrl);
    thumbnailFrame.append(thumbnailImage);
    // The name row is the website icon and the name on the left, and the air date and duration stacked on the right,
    // like on the website's cards.
    const sourceFaviconImage = document.createElement("img");
    sourceFaviconImage.className = "channel-browse-source-favicon source-favicon";
    sourceFaviconImage.alt = video.sourceKey;
    sourceFaviconImage.referrerPolicy = "no-referrer";
    this.imageLoader.loadInto(sourceFaviconImage, video.faviconUrl);
    const titleNameText = textLabel("", "channel-browse-title-name");
    writeTitleLine(titleNameText, episodeRowTitles.titleLine, episodeRowTitles.otherWebsite, video, this.imageLoader);
    // The season and episode lines share one line under the name so each row stays short.
    const seasonAndEpisodeLinesRow = document.createElement("div");
    seasonAndEpisodeLinesRow.className = "channel-browse-lines";
    for (const seasonOrEpisodeLine of episodeRowTitles.seasonAndEpisodeLines) {
      const seasonOrEpisodeLineElement = textLabel("", "channel-browse-line");
      writeTitleLine(
        seasonOrEpisodeLineElement,
        seasonOrEpisodeLine,
        episodeRowTitles.otherWebsite,
        video,
        this.imageLoader,
      );
      seasonAndEpisodeLinesRow.append(seasonOrEpisodeLineElement);
    }
    const airDateAndDurationRow = document.createElement("div");
    airDateAndDurationRow.className = "channel-browse-details";
    if (episodeRowTitles.airDate !== null) {
      airDateAndDurationRow.append(
        textLabel(new Date(episodeRowTitles.airDate).toLocaleDateString(), "channel-browse-detail"),
      );
    }
    if (episodeRowTitles.durationSeconds !== null) {
      airDateAndDurationRow.append(
        textLabel(formatVideoDuration(episodeRowTitles.durationSeconds), "channel-browse-detail"),
      );
    }
    const nameAndLinesColumn = document.createElement("div");
    nameAndLinesColumn.className = "channel-browse-text";
    const titleNameRow = document.createElement("div");
    titleNameRow.className = "channel-browse-name-row";
    titleNameRow.append(sourceFaviconImage, titleNameText, airDateAndDurationRow);
    nameAndLinesColumn.append(titleNameRow, seasonAndEpisodeLinesRow);
    const description = video.description?.trim() ?? "";
    if (description.length > 0) nameAndLinesColumn.append(textLabel(description, "channel-browse-description"));
    episodeRow.append(channelPositionText, thumbnailFrame, nameAndLinesColumn);
    episodeRow.addEventListener("click", () => {
      const channel = this.shownChannelValue;
      if (channel !== null) this.listener.onBrowsedVideoChosen(channel, video);
    });
    return episodeRow;
  }

  // TODO: Validate
  private episodeRows(): HTMLButtonElement[] {
    return [...this.episodeRowsList.children] as HTMLButtonElement[];
  }

  // TODO: Validate
  private focusedRowIndex(): number | null {
    const focusedRowIndex = this.episodeRows().indexOf(document.activeElement as HTMLButtonElement);
    return focusedRowIndex === -1 ? null : focusedRowIndex;
  }

  // TODO: Validate
  private focusedVideo(): GuideVideo | null {
    const focusedRowIndex = this.focusedRowIndex();
    return focusedRowIndex === null ? null : (this.shownVideos[focusedRowIndex] ?? null);
  }

  // TODO: Validate
  private focusRow(rowIndex: number): void {
    const episodeRows = this.episodeRows();
    if (episodeRows.length === 0) return;
    const focusedRowIndex = Math.min(Math.max(rowIndex, 0), episodeRows.length - 1);
    const focusedRow = episodeRows[focusedRowIndex];
    if (focusedRow === undefined) return;
    focusedRow.focus({ preventScroll: true });
    focusedRow.scrollIntoView({ block: "nearest" });
    const channel = this.shownChannelValue;
    // Keeps a whole page loaded past the focused row, so the next page is already there when it is reached.
    if (channel?.hasMoreVideos && focusedRowIndex >= episodeRows.length - EXTRA_LOADED_EPISODE_COUNT) {
      this.listener.onBrowsedVideosNearEnd(channel);
    }
  }

  // TODO: Validate
  /** Counts how many rows fit in the list's height, so page up and page down move by one screen of rows. */
  private visibleRowCount(): number {
    const firstEpisodeRowHeight = this.episodeRows()[0]?.offsetHeight ?? 0;
    if (firstEpisodeRowHeight === 0) return 1;
    return Math.max(Math.floor(this.episodeRowsList.clientHeight / firstEpisodeRowHeight) - 1, 1);
  }
}
