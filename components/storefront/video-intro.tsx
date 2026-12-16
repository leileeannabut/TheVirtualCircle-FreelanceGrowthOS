import { SectionShell } from "./section-shell";

export function VideoIntro({ embedUrl, heading, name }: { embedUrl: string; heading: string | null; name: string }) {
  return (
    <SectionShell id="intro" eyebrow="Say hello" heading={heading ?? `A quick intro from ${name.split(" ")[0]}`}>
      <div className="mx-auto aspect-video max-w-4xl overflow-hidden rounded-2xl border border-neutral-200 shadow-lg">
        <iframe src={embedUrl} title={`Intro video from ${name}`} loading="lazy" className="size-full"
                allow="accelerometer; encrypted-media; picture-in-picture; fullscreen"
                referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" />
      </div>
    </SectionShell>
  );
}
