import { useJson } from "@/hooks/use-json";
import { AppSettings } from "@/hooks/use-settings";
import { AccountStatus } from "@/components/auth/AccountStatus";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  History,
  Monitor,
  Moon,
  Settings as SettingsIcon,
  Sun,
  Trash2,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Dispatch, SetStateAction, useEffect, useState } from "react";
import { MdWarning } from "react-icons/md";

export default function Settings({ settings, setSettings }: {
    settings: AppSettings;
    setSettings: Dispatch<SetStateAction<AppSettings>>;
}) {
  const { theme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const { json: history, clear: clearHistory } = useJson({ type: "history" });

  useEffect(() => setMounted(true), []);

  const themeOptions: {value: AppSettings["theme"], label: string, icon: any}[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  return (
    <div className="flex flex-col gap-8 pb-20 max-w-2xl animate-in fade-in duration-500">
      <div>
        <h1 className="text-3xl md:text-4xl font-display font-extrabold tracking-tight flex items-center gap-3">
          <SettingsIcon size={32} className="text-primary" />
          Settings
        </h1>
        <p className="text-muted-foreground mt-2">
          Manage appearance and your locally saved data.
        </p>
      </div>

      {/* Appearance */}
      <section className="bg-card border rounded-2xl p-6 space-y-4">
        <h2 className="font-bold text-lg">Appearance</h2>
        <p className="text-sm text-muted-foreground -mt-2">
          Choose how Anime Hub looks on this device.
        </p>
        <div className="grid grid-cols-3 gap-3">
          {themeOptions.map((opt) => {
            const active = mounted && theme === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => setSettings(p=> ({...p, theme: opt.value}))}
                className={cn(
                  "flex flex-col items-center justify-center gap-2 py-4 rounded-xl border text-sm font-medium transition-colors",
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border hover:bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                <opt.icon size={20} />
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Downloads */}
      <section className="bg-card border rounded-2xl p-6 space-y-4">
        <h2 className="font-bold text-lg">Downloads</h2>
        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-4">
          <div>
            <p className="font-medium text-sm">Max parallel downloads</p>
            <p className="text-xs text-muted-foreground">
              Choose how many downloads can run at the same time.
            </p>
          </div>
          <Select
            value={settings.maxParallelDownloads.toString()}
            onValueChange={(value) => {
              const acceptable = ["1", "3", "5", "10", "unlimited"]
              let valCleaned = acceptable.includes(value) ? value : "1"
              setSettings((previous) => ({
                ...previous,
                maxParallelDownloads:
                  valCleaned === "unlimited" ? "unlimited" : Number(valCleaned),
              }))
            }}
          >
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">1</SelectItem>
              <SelectItem value="3">3</SelectItem>
              <SelectItem value="5">5</SelectItem>
              <SelectItem value="10">10</SelectItem>
              <SelectItem value="unlimited">Unlimited</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </section>

      <AccountStatus />

      {/* Data */}
      <section className="bg-card border rounded-2xl p-6 space-y-5">
        <h2 className="font-bold text-lg">Your Data</h2>

        <div className="flex items-center justify-between gap-4 py-3 border-t border-border/60">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-muted text-muted-foreground">
              <History size={18} />
            </div>
            <div>
              <p className="font-medium text-sm">Watch History</p>
              <p className="text-xs text-muted-foreground">
                {history.length} anime{history.length === 1 ? "" : "s"} watched
              </p>
            </div>
          </div>
          <button
            onClick={() => clearHistory.mutateAsync(10_000)}
            disabled={history.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-muted hover:bg-destructive hover:text-destructive-foreground disabled:opacity-40 disabled:hover:bg-muted disabled:hover:text-muted-foreground transition-colors"
          >
            <Trash2 size={14} /> Clear
          </button>
        </div>
      </section>

      {/* About */}
      <section className="bg-card border rounded-2xl p-6 space-y-3">
        <h2 className="font-bold text-lg flex items-center gap-2">
          <MdWarning size={20} className="text-primary" /> Disclaimer
        </h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Anime Hub is a passion-project database for browsing anime, seasons,
          and rankings, powered by the{" "}
          <a
            href="https://jikan.moe"
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline font-medium"
          >
            Jikan API
          </a>{" "}
          (an unofficial MyAnimeList API). Not affiliated with MyAnimeList.
        </p>
      </section>
    </div>
  );
}
