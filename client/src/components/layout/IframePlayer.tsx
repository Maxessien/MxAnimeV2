import { useEffect, useState } from "react";
import { MdFullscreen, MdFullscreenExit } from "react-icons/md";
import { cn } from "@/lib/utils";

type IframePlayerProps = {
  src: string;
  title: string;
  className?: string;
  allow?: string;
};

export function IframePlayer({
  src,
  title,
  className,
  allow = "autoplay; encrypted-media; picture-in-picture; fullscreen",
}: IframePlayerProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!isFullscreen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsFullscreen(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFullscreen]);

  return (
    <>
      <p className="mb-2 shrink-0 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-tight text-foreground">
        If Fullscreen not working? Use the button at the top of video.
      </p>
      <div
        className={cn(
          "w-full",
          isFullscreen &&
            "fixed inset-0 z-99999 flex h-dvh w-screen max-w-none flex-col bg-black p-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]",
        )}
      >
        <div
          className={cn(
            "relative aspect-video w-full overflow-hidden rounded-xl border border-card-border bg-black shadow-xl",
            className,
            isFullscreen && "min-h-0 flex-1 aspect-auto rounded-none border-0 shadow-none",
          )}
        >
          <iframe
            src={src}
            title={title}
            className="absolute inset-0 h-full w-full border-0"
            allow={allow}
            allowFullScreen
          />
          <button
            type="button"
            onClick={() => setIsFullscreen((current) => !current)}
            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            aria-pressed={isFullscreen}
            className="absolute right-2 top-2 z-10 rounded-full bg-black/50 p-1.5 cursor-pointer text-white transition-colors hover:bg-black"
          >
            {isFullscreen ? <MdFullscreenExit size={22} /> : <MdFullscreen size={22} />}
          </button>
        </div>
      </div>
    </>
  );
}
