import {
  AnilinkServiceOptions,
  AniListGraphQLResponse,
  AniListGraphQLSearchResponse,
  ANIME_FORMATS,
  ANIME_STATUS,
  AnimeFormat,
  AnimeRelationEdge,
  AnimeSeason,
  AnimeSort,
  AugmentedAnimeMedia,
  FORMAT,
  FuzzyDateInput,
  MediaStatus,
  PageInfo,
  PaginatedRecentEpisodes,
  PaginatedSearchResponse,
  RawMediaWithRelations,
  RecentEpisode,
  SyntheticAiringScheduleNode,
} from "@/types/anilist";
import {
  MEDIA_BY_MAL_ID_QUERY,
  PREQUEL_MINIMAL_QUERY,
  RECENTLY_AIRED,
} from "./queries";
import axios from "axios";

export const ANILIST_GRAPHQL_ENDPOINT = "https://graphql.anilist.co";

export class AnilinkService {
  private readonly endpoint: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: AnilinkServiceOptions) {
    this.endpoint = options?.endpoint ?? ANILIST_GRAPHQL_ENDPOINT;
    // Uses global fetch in browsers, Node 18+, Edge runtimes, or custom injected fetch
    this.fetchFn = options?.fetchFn ?? globalThis.fetch.bind(globalThis);
  }

  /**
   * Universal GraphQL executor safe for both Browser and Node.js
   */
  private async executeQuery<T>(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T | null> {
    const response = await this.fetchFn(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      if (response.status === 404) return null;
      const text = await response.text();
      throw new Error(`AniList GraphQL error (${response.status}): ${text}`);
    }

    const payload = (await response.json()) as {
      data?: { Media?: T };
      errors?: Array<{ message: string; status?: number }>;
    };

    if (payload.errors && payload.errors.length > 0) {
      const isNotFound = payload.errors.some(
        (err) => err.status === 404 || /not found/i.test(err.message),
      );
      if (isNotFound) return null;
      throw new Error(payload.errors.map((e) => e.message).join(", "));
    }

    return payload.data?.Media ?? null;
  }

  /**
   * Fetches anime metadata by MyAnimeList ID with:
   * - Strict Anime-only relations (Manga/Novels filtered out)
   * - Relation node IDs presented as MyAnimeList IDs (`idMal`)
   * - Calculated TV season number
   */
  async getAnimeByMalId(
    malId: number | string,
  ): Promise<AugmentedAnimeMedia | null> {
    const numericMalId =
      typeof malId === "string" ? parseInt(malId, 10) : malId;
    if (isNaN(numericMalId)) {
      throw new Error(`Invalid malId: ${malId}`);
    }

    const rawMedia = await this.executeQuery<RawMediaWithRelations>(
      MEDIA_BY_MAL_ID_QUERY,
      { idMal: numericMalId },
    );
    if (!rawMedia) return null;

    // Filter non-anime relations and map node fields
    const animeEdges: AnimeRelationEdge[] = (
      rawMedia.relations?.edges ?? []
    ).filter(
      (edge) =>
        edge.node?.type === "ANIME" &&
        ANIME_FORMATS.has(edge.node?.format) &&
        edge.node?.format !== "MUSIC",
    );

    // Traverse prequel relations to determine TV season number
    const seasonNumber = await this.calculateSeasonNumber(rawMedia);

    const epCount =
      rawMedia.episodes ??
      rawMedia.nextAiringEpisode.episode ??
      rawMedia.airingSchedule.nodes.reduce(
        (prev, curr) => (prev.episode > curr.episode ? prev : curr),
        { episode: 0 },
      ).episode;

    const schedule =
      rawMedia.airingSchedule.nodes.length === 0 &&
      rawMedia.status === "FINISHED"
        ? this.constructAiringSchedule(
            epCount,
            rawMedia.startDate,
            rawMedia.endDate,
          )
        : rawMedia.airingSchedule.nodes.length < epCount
          ? this.constructAiringSchedule(
              epCount,
              rawMedia.startDate,
              rawMedia.endDate,
            )
          : rawMedia.airingSchedule.nodes;

    return {
      ...rawMedia,
      airingSchedule: { nodes: schedule },
      seasonNumber,
      relations: {
        edges: animeEdges,
      },
    };
  }

  private async calculateSeasonNumber(
    initialMedia: RawMediaWithRelations,
  ): Promise<number> {
    if (initialMedia.format !== "TV") {
      return 1;
    }

    let currentRelations = initialMedia.relations?.edges ?? [];
    let tvSeasonCount = 1;
    const visitedIds = new Set<number>([initialMedia.id]);

    while (true) {
      const prequelEdge = currentRelations.find(
        (edge) =>
          edge.relationType === "PREQUEL" && edge.node?.type === "ANIME",
      );

      if (!prequelEdge || !prequelEdge.node) {
        break;
      }

      const nextId = prequelEdge.node.id;
      if (visitedIds.has(nextId)) {
        break; // Guard against recursive loops
      }
      visitedIds.add(nextId);

      // Only increment for TV broadcast releases
      if (prequelEdge.node.format === "TV") {
        tvSeasonCount += 1;
      }

      const parentNode = await this.executeQuery<{
        id: number;
        format: string;
        relations: {
          edges: Array<{
            relationType: string;
            node: { id: number; idMal: number; type: string; format: string };
          }>;
        };
      }>(PREQUEL_MINIMAL_QUERY, { id: nextId });

      if (!parentNode) break;
      currentRelations = (parentNode.relations?.edges ?? []) as any;
    }

    // Title heuristic fallback if graph link is missing or flat
    if (tvSeasonCount === 1) {
      const parsedSeason = this.extractSeasonFromTitle(
        initialMedia.title.english || initialMedia.title.romaji || "",
      );
      if (parsedSeason && parsedSeason > 1) {
        return parsedSeason;
      }
    }

    return tvSeasonCount;
  }

  private constructAiringSchedule(
    episodes: number | null | undefined,
    startDate: FuzzyDateInput | Date | string | null | undefined,
    endDate?: FuzzyDateInput | Date | string | null | undefined,
  ): SyntheticAiringScheduleNode[] {
    if (!episodes || episodes <= 0) return [];

    const parseToMs = (
      val: FuzzyDateInput | Date | string | null | undefined,
    ): number | null => {
      if (!val) return null;
      if (val instanceof Date)
        return isNaN(val.getTime()) ? null : val.getTime();
      if (typeof val === "string") {
        const ms = new Date(val).getTime();
        return isNaN(ms) ? null : ms;
      }
      if (typeof val === "object" && val.year) {
        const date = new Date(
          Date.UTC(val.year, (val.month ?? 1) - 1, val.day ?? 1),
        );
        return isNaN(date.getTime()) ? null : date.getTime();
      }
      return null;
    };

    const startMs = parseToMs(startDate);
    if (startMs === null) return [];

    const endMs = parseToMs(endDate);
    const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const nowInSeconds = Math.floor(Date.now() / 1000);

    const stepMs =
      episodes > 1 && endMs !== null && endMs > startMs
        ? (endMs - startMs) / (episodes - 1)
        : ONE_WEEK_MS;

    return Array.from({ length: episodes }, (_, index) => {
      const episodeNumber = index + 1;
      const airDateMs = Math.round(startMs + index * stepMs);
      const airingAt = Math.floor(airDateMs / 1000);

      return {
        id: episodeNumber,
        episode: episodeNumber,
        airingAt,
        timeUntilAiring: airingAt - nowInSeconds,
      };
    });
  }

  private extractSeasonFromTitle(title: string): number | null {
    const seasonMatch =
      title.match(/(?:season\s*|s)(\d+)/i) ||
      title.match(/(\d+)(?:st|nd|rd|th)\s+season/i);
    if (seasonMatch) return parseInt(seasonMatch[1], 10);

    const romanMatch = title.match(/\b(II|III|IV|V|VI)\b$/i);
    if (romanMatch) {
      const romanMap: Record<string, number> = {
        II: 2,
        III: 3,
        IV: 4,
        V: 5,
        VI: 6,
      };
      return romanMap[romanMatch[1].toUpperCase()] ?? null;
    }

    return null;
  }
}

export const anilinkService = new AnilinkService();

export async function getRecentlyReleasedEpisodes(
  page: number = 1,
  perPage: number = 20,
  startTime?: number,
  endTime?: number,
): Promise<PaginatedRecentEpisodes> {
  const currentTimestampInSeconds = startTime ?? Math.floor(Date.now() / 1000);
  const endTimestampInSeconds = endTime ?? 0;

  const query = RECENTLY_AIRED;

  const { data } = await axios.post<AniListGraphQLResponse>(
    ANILIST_GRAPHQL_ENDPOINT,
    {
      query,
      variables: {
        airingAt_lesser: currentTimestampInSeconds,
        airingAt_greater: endTimestampInSeconds,
        page,
        perPage,
      },
    },
    {
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    },
  );

  if (data.errors && data.errors.length > 0) {
    throw new Error(data.errors.map((e) => e.message).join(", "));
  }

  const pageInfo: PageInfo = data.data?.Page?.pageInfo ?? {
    total: 0,
    perPage,
    currentPage: page,
    lastPage: 1,
    hasNextPage: false,
  };

  const rawEpisodes = data.data?.Page?.airingSchedules ?? [];

  const episodes = rawEpisodes.filter(
    (item): item is RecentEpisode => typeof item.media?.idMal === "number",
  );

  return {
    pageInfo,
    data: episodes,
  };
}

export async function getAnimeList(
  page: number,
  format: AnimeFormat | "All",
  year: number | "All",
  season: AnimeSeason | "All",
  sorts: AnimeSort[],
  status: MediaStatus | "All",
  searchQuery?: string,
  perPage: number = 30,
): Promise<PaginatedSearchResponse> {
  const now = new Date().getFullYear();

  // Escape quoted strings
  if (searchQuery?.startsWith('"')) searchQuery = searchQuery.slice(1);
  if (searchQuery?.endsWith('"'))
    searchQuery = searchQuery.slice(0, searchQuery.length - 1);

  const query = `
    query {
      Page(page: ${page}, perPage: ${perPage}) {
        pageInfo {
          currentPage
          hasNextPage
          total
          lastPage
          perPage
        }
        media(
          sort: [${sorts}]
          format_in: [${format === "All" ? FORMAT : format}]
          startDate_greater: ${year === "All" ? "19000101" : `${now}0101`}
          endDate_lesser: ${now}1231
          status_in: [${status === "All" ? ANIME_STATUS : status}]
          ${season === "All" ? "" : `season: ${season}`}
          ${searchQuery ? `search: "${searchQuery}"` : ""}
          type: ANIME
        ) {
          startDate {
            year
          }
          coverImage {
            extraLarge
            large
            medium
          }
          description
          episodes
          format
          idMal
          id
          title {
            english
            romaji
          }
        }
      }
    }
  `;

  const {
    data: { data, errors },
  } = await axios.post<AniListGraphQLSearchResponse>(ANILIST_GRAPHQL_ENDPOINT, {
    query,
  });

  if (!data || !data.Page || errors)
    throw new Error(errors?.[0]?.message ?? "No data returned");

  return {
    pageInfo: data.Page.pageInfo ?? {
      currentPage: page,
      hasNextPage: false,
      lastPage: page,
      perPage,
      total: page,
    },
    data: data.Page.media.filter(
      (v) => v.idMal,
    ) as PaginatedSearchResponse["data"],
  };
}
