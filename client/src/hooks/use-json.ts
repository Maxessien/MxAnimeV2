import { getDownloads } from "@/lib/local-store";
import {
  QueryOptions,
  useMutation,
  MutateOptions,
  useQuery,
} from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

export type JsonFiles = "downloads" | "saved" | "history";

export type JsonData<T> = { waitTime?: number } & ({anime: T[]} | {anime: T})

export function useJson<T>({
  queryOptions,
  addOptions,
  removeOptions,
  clearOptions,
  type,
}: {
  queryOptions?: QueryOptions<
    T[],
    Error,
    T[],
    readonly JsonFiles[]
  >;
  addOptions?: MutateOptions<
    void,
    Error,
    JsonData<T>,
    void
  >;
  removeOptions?: MutateOptions<void, Error, {filter: (v: T[]) => T[], waitTime?: number}, void>;
  clearOptions?: MutateOptions<void, Error, number | undefined, void>;
  type: JsonFiles;
}) {
  const [json, setJson] = useState<T[]>([]);

  const query = useQuery<T[], Error, T[], readonly JsonFiles[]>({
    ...queryOptions,
    queryKey: [type],
    queryFn: ({ queryKey }) => getDownloads(queryKey[0] + ".json"),
  });

  const queryIsFetchingRef = useRef(query.isFetching)
  queryIsFetchingRef.current = query.isFetching

  const wait = async (waitTime: number, checkInterval: number = 500) => {
    const check = checkInterval < waitTime ? checkInterval : (waitTime / 5)
    
    await new Promise<void>((res) => {
      let interval = setInterval(() => {
        if (waitTime <= 0 || !queryIsFetchingRef.current) {
          clearInterval(interval)
          res()
        }
        waitTime -= check
      }, check)
    })
  }

  const add = useMutation<
    void,
    Error,
    JsonData<T>,
    void
    >({
    onError: ()=>{ toast.error("Couldn't save changes") },
    ...addOptions,
    mutationFn: async ({anime, waitTime = 10_000}) => {
      await wait(waitTime)
      if (query.isFetching) {
        toast.error("Fetching local store...");
        throw new Error("local store in read state")
      };

      const parsedAnime = Array.isArray(anime) ? anime : [anime];
      const newVal = [...json, ...parsedAnime];
      await invoke("save_json_file", {
        json: JSON.stringify(newVal),
        file: `${type}.json`,
      });
      setJson(newVal);
    },
    retry: 3,
  });

  const remove = useMutation<void, Error, {filter: (v: T[]) => T[], waitTime?: number}, void>({
    ...removeOptions,
    mutationFn: async ({filter, waitTime = 10_000}) => {
      await wait(waitTime)
      if (query.isFetching) {
        toast.error("Fetching local store...");
        throw new Error("Local store in read state")
      };

      await invoke("save_json_file", {
        json: JSON.stringify(filter(json)),
        file: `${type}.json`,
      });
      setJson((dl) => filter(dl));
    },
    retry: 3,
  });

  const clear = useMutation({
    ...clearOptions,
    mutationFn: async (waitTime?: number) => {
      await wait(waitTime || 10_000)
      if (query.isFetching) {
        toast.error("Fetching local store...");
        throw new Error("Local store in read state")
      };

      await invoke("save_json_file", { json: "[]", file: `${type}.json` });
      setJson([]);
    },
    retry: 3,
  });

  useEffect(() => {
    if (query.data)
      setJson(query.data);
  }, [query.dataUpdatedAt, query.errorUpdatedAt]);

  return {
    query,
    add,
    remove,
    clear,
    json,
  };
}