import { DownloadStatus } from "@/types/apiResponses";
import { UseMutateAsyncFunction } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import axios from "axios";
import { toast } from "react-toastify";
import { downloadQueue, ongoingDownloadQueue } from "./queue";
import {
  isPermissionGranted,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { RecentEpisode } from "@/types/anilist";
import { Anime } from "@/types/jikan";

export const BACKEND_URL = import.meta.env.VITE_BACKEND_URL;

export type AnimeSummary = {
  mal_id: number;
  title: string;
  image: string | null;
  type?: string | null;
  episode: {
    ep: string | number;
    season: string | number;
    path: string;
    quality: number;
  };
  score?: number | null;
  imagePath?: string
};

export type AnimeSaved = Pick<RecentEpisode, "media" | "episode">

export function animeToSaved(anime: Anime): AnimeSaved {
  return {
    episode: anime.episodes ?? 0,
    media: {
      id: anime.mal_id,
      idMal: anime.mal_id,
      format: anime.type ?? "UNKNOWN",
      description: anime.synopsis,
      title: {
        romaji: anime.title,
        english: anime.title_english,
      },
      coverImage: {
        large: anime.images.webp.large_image_url,
        extraLarge: anime.images.webp.large_image_url,
        medium: anime.images.webp.large_image_url,
      },
      startDate: {
        year: anime.year ?? 0,
      },
    },
  };
}


async function getDownloads<T>(subPath: string) {
  let file = await invoke<string>("get_json_file", {
    subPath, defaultJson: "[]"
  });
  let downloads: T[] = JSON.parse(file);

  return downloads;
}

function callDlLoop(
  mutateAsync: UseMutateAsyncFunction<
    void,
    Error,
    AnimeSummary | AnimeSummary[],
    void
    >
) {
  while (
    ongoingDownloadQueue.currentQuantity < ongoingDownloadQueue.maxCapacity &&
    downloadQueue.getElements.length > 0
  ) {
    downloadAnime(mutateAsync);
  }
}

async function downloadAnime(
  mutateAsync: UseMutateAsyncFunction<
    void,
    Error,
    AnimeSummary | AnimeSummary[],
    void
  >,
) {
  const info = downloadQueue.pop();
  ongoingDownloadQueue.currentQuantity++
  const safeTitle = info.title.replace(/[<>:"/\\|?*]/g, "_");

  const { mal_id, episode } = info;

  let ongoingAdded: { active: boolean; taskId: string | number } = {
    active: false,
    taskId: "",
  };

  try {
    const {
      data: { taskId, isCompressed, episode: ep },
    } = await axios.get<{
      taskId: number | string;
      episode: DownloadStatus["episode"];
      isCompressed: boolean;
    }>(`${BACKEND_URL}/show/download`, {
      params: {
        mal_id,
        eId: episode.ep,
        sId: episode.season,
        dl_quality: episode.quality,
      },
    });

    let status: DownloadStatus | undefined =
      isCompressed && ep
        ? {
            episode: ep,
            status: {
              progress: 100,
              status: "completed",
              epInfo: {
                episodeId: Number(episode.ep),
                malId: mal_id,
                quality: episode.quality.toString(),
                season: Number(episode.season),
              },
            },
          }
        : undefined;

    ongoingDownloadQueue.push({
      anime: {
        image: info.image,
        title: `${info.title} - Episode ${episode.ep}`,
      },
      curr: 0,
      total: 100,
      status: status?.status ?? null,
      id: taskId,
      isCancelled: false,
      isPaused: false
    });

    ongoingAdded = {
      active: true,
      taskId,
    };

    const granted = await isPermissionGranted();

    while (!status || status.status.status === "pending") {
      const ongoing = ongoingDownloadQueue
        .traverse()
        .find((v) => v.id === taskId);

      if (ongoing && ongoing.isCancelled) break;

      const { data } = await axios.get<DownloadStatus>(
        `${BACKEND_URL}/show/status/${taskId}`,
      );

      ongoingDownloadQueue.updateStatus(taskId, data.status);

      status = data;

      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    if (!status) throw new Error("Status not found");

    if (status.status.status === "completed" && status.episode) {
      const size = status.episode.fileSize
      const entry = ongoingDownloadQueue.getElements.find(v => v.id === taskId)
      if (entry && size && size > 0) entry.total = size / (1024 * 1024)

      const [path, imgPath] = await invoke<string>("dl_file", {
        url: status.episode.fileUrl,
        saveAs: `${safeTitle} - Episode ${episode.ep}.mkv`,
        taskId: taskId.toString(),
        imageUrl: info.image,
      });

      if (path)
        await mutateAsync({
          ...info,
          imagePath: imgPath,
          episode: {
            ep: episode.ep,
            path,
            season: episode.season,
            quality: episode.quality,
          },
        });

      if (granted)
        sendNotification({
          title: `${safeTitle} - Episode ${episode.ep}.mkv`,
          body: "Download complete",
          ongoing: false,
          id: Number(taskId),
        });
    }

    if (status.status.status === "error") {
      if (granted)
        sendNotification({
          title: `${safeTitle} - Episode ${episode.ep}.mkv`,
          body: "Download failed",
          ongoing: false,
          id: Number(taskId),
        });
      throw new Error("server error");
    }

    ongoingDownloadQueue.removeById(taskId);
  } catch (err) {
    console.log("Failed download", err);
    if (ongoingAdded.active)
      ongoingDownloadQueue.removeById(ongoingAdded.taskId);
    toast.error(`${info.title} - Episode ${episode.ep} download failed`);
  } finally {
    ongoingDownloadQueue.currentQuantity--
    return callDlLoop(mutateAsync);
  }
}

export { downloadAnime, getDownloads, callDlLoop };
