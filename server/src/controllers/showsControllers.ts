import { Request, Response } from "express";
import { randomInt } from "node:crypto";
import { downloadAbortControllers, downloadTasks } from "../configs/config.js";
import { Episode } from "../models/showModel.js";
import { CLIENT_ERROR, SUCCESS } from "../utils/httpCodes.js";
import { dlAndCompress, generateSmallerResEntries } from "../utils/media.js";
import { handler, signalPromise } from "../utils/shows.js";
import { ParsedTorrentioStream } from "../types/torrentio.js";
import { AddQueryQualities, Tasks } from "../types/show.js";
import { convertRes, getSubplTorrent } from "../utils/torrentsFetchers.js";

const downloadEpisode = async (req: Request, res: Response) =>
  handler(res, async () => {
    const { dl_quality, mal_id, eId, sId } = req.query;

    if (!mal_id || !dl_quality || !eId || !sId)
      return res
        .status(CLIENT_ERROR.BAD_REQUEST)
        .json({ message: "Invalid mal_id or dl_quality" });

    const ep = await Episode.findOne({
      malId: mal_id.toString(),
      quality: Number(dl_quality.toString()),
      eId: eId.toString(),
      sId: sId.toString(),
    }).lean();

    if (!ep)
      return res
        .status(CLIENT_ERROR.BAD_REQUEST)
        .json({ message: "Episode not found" });

    if (ep.isCompressed)
      return res
        .status(SUCCESS.OK)
        .json({
          taskId: randomInt(1_000_000),
          episode: ep,
          isCompressed: true,
        });

    const epInfo: Tasks["epInfo"] = {
      episodeId: Number(eId),
      malId: Number(mal_id),
      quality: dl_quality.toString(),
      season: Number(sId),
    };

    let taskExists: (Tasks & { taskId: number }) | undefined;

    for (const [id, tsk] of downloadTasks.entries()) {
      const info = tsk.epInfo;
      if (
        info.episodeId === epInfo.episodeId &&
        info.malId === epInfo.malId &&
        info.quality === epInfo.quality &&
        info.season === epInfo.season
      ) {
        taskExists = { ...tsk, taskId: id };
        break;
      }
    }

    if (taskExists)
      return res
        .status(SUCCESS.CREATED)
        .json({
          taskId: taskExists.taskId,
          episode: null,
          isCompressed: false,
        });

    let taskId: number;

    do {
      taskId = randomInt(1_000_000);
    } while (downloadTasks.has(taskId));

    const globalController = new AbortController()

    downloadAbortControllers.set(taskId, {
      globalController,
      stageControllers: {
        apify: new AbortController(),
        cloudConvert: new AbortController(),
        ffmpeg: new AbortController(),
        pikpak: new AbortController(),
        seedr: new AbortController(),
      }
    })

    downloadTasks.set(taskId, {
      status: "pending",
      progress: 0,
      epInfo,
      stage: null,
    });

    void Promise.race([
      dlAndCompress(taskId, epInfo, ep.magnetUri),
      signalPromise(globalController.signal)
    ])
      .catch((error) => {
        console.error("Episode download task failed:", error);
        if (!downloadTasks.has(taskId)) return
        downloadTasks.set(taskId, {
          status: "error",
          progress: 0,
          epInfo,
          stage: null,
        });
    });

    return res
      .status(SUCCESS.CREATED)
      .json({ taskId, episode: null, isCompressed: false });
  });

const getDownloadStatus = async (req: Request, res: Response) =>
  handler(res, async () => {
    const { id: taskId } = req.params;

    if (!taskId)
      return res
        .status(CLIENT_ERROR.BAD_REQUEST)
        .json({ message: "Invalid taskId" });

    const status = downloadTasks.get(Number(taskId));

    if (!status)
      return res
        .status(CLIENT_ERROR.BAD_REQUEST)
        .json({ message: "Task not found" });

    if (status.status === "completed") {
      let episode = await Episode.findOne({
        malId: status.epInfo.malId.toString(),
        eId: status.epInfo.episodeId,
        sId: status.epInfo.season,
        quality: status.epInfo.quality,
      } as any);

      downloadTasks.delete(Number(taskId));
      downloadAbortControllers.delete(Number(taskId));

      return res.status(SUCCESS.OK).json({ episode, status });
    }

    if (status.status === "error") {
      downloadTasks.delete(Number(taskId));
      downloadAbortControllers.delete(Number(taskId));
    }
    const {epInfo, progress, filename} = status

    return res.status(SUCCESS.OK).json({ status: {
      status: status.status, epInfo, progress, filename
    }, episode: null });
  });

const addEpisode = (req: Request, res: Response) =>
  handler(res, async () => {
    const { mal_id, eId, sId, qualities } = req.body;

    const qualitiesTyped = qualities as AddQueryQualities[];

    if (!mal_id || !eId || !sId)
      return res
        .status(CLIENT_ERROR.BAD_REQUEST)
        .json({ message: "Invalid mal_id or eId or sid" });

    const hasIdx = await Episode.find({
      malId: mal_id.toString(),
      eId: eId.toString(),
      sId: sId.toString(),
    })
      .select(["malId", "quality", "eId", "sId"])
      .lean();

    if (hasIdx.length > 0) {
      return res.status(SUCCESS.OK).json(hasIdx);
    }

    let anime: ParsedTorrentioStream[] = [];

    if (!qualitiesTyped || qualitiesTyped.length === 0) {
      let filteredQuality = await getSubplTorrent(mal_id, eId.toString());

      if (filteredQuality) anime = generateSmallerResEntries(filteredQuality);
    } else
      anime = generateSmallerResEntries(qualitiesTyped.map(({ magnetUri, quality }) => ({
        magUri: magnetUri,
        resolution: quality,
      })));

    if (anime.length === 0)
      return res
        .status(CLIENT_ERROR.NOT_FOUND)
        .json({ message: "Torrents not found" });

    const parsed = anime.map((v) => ({
      eId: eId.toString(),
      sId: sId.toString(),
      isCompressed: false,
      magnetUri: v.magUri,
      malId: mal_id.toString(),
      quality: convertRes(v.resolution),
    }))

    await Episode.insertMany(parsed);

    return res.status(SUCCESS.CREATED).json(parsed);
  });


export { addEpisode, downloadEpisode, getDownloadStatus };
