import { type ComponentType, lazy, useState } from "react";

/**
 * A page loaded on demand, that can also be fetched ahead.
 *
 * The public pages arrive already written in the HTML. Taking over with a plain `lazy` would
 * replace that text with a loading screen, then show it again: a page fetched ahead with
 * `preload` renders at once instead.
 */
export function routeChunk<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let ready: ComponentType<Props> | null = null;
  const preload = async () => {
    ready = await load();
  };
  const Later = lazy(async () => ({ default: await load() }));
  // biome-ignore lint/correctness/noComponentHookFactories: called once per page, when the app loads
  function Chunk(props: Props) {
    // Chosen once: switching component after the first render would mount the page twice.
    const [View] = useState<ComponentType<Props>>(() => ready ?? (Later as ComponentType<Props>));
    return <View {...props} />;
  }
  return Object.assign(Chunk, { preload });
}
