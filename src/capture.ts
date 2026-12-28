import type { Browser } from "playwright";
import type { Config, Shot, Variant } from "./config.js";
import { film } from "./film.js";
import type { SignedIn } from "./login.js";
import { record } from "./record.js";
import { openStage } from "./stage.js";

export type Capture = { data: Buffer; steady: boolean; unredacted: string[]; unanswered: string[] };

export async function capture(browser: Browser, config: Config, shot: Shot, variant: Variant, root?: string, signedIn?: SignedIn): Promise<Capture> {
  const stage = await openStage(browser, config, shot, variant, root, signedIn);
  try {
    if (shot.steps) {
      const { scenes, moves, steady } = await record(stage, shot, variant);
      return { data: await film(browser, shot, variant, scenes, moves), steady, unredacted: stage.unredacted(), unanswered: stage.unanswered() };
    }
    const { png, steady } = await stage.take({ selector: shot.selector, fullPage: shot.fullPage });
    return { data: png, steady, unredacted: stage.unredacted(), unanswered: stage.unanswered() };
  } finally { await stage.close(); }
}
