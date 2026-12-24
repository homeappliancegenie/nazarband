// AI engine, loaded on demand by the content script. Everything runs on the device:
// no image or video frame ever leaves the browser.
import { Human } from "@vladmandic/human";

let human = null;
let loading = null;

const config = (base) => ({
  modelBasePath: base,
  backend: "webgl",
  debug: false,
  async: true,
  warmup: "none",
  cacheSensitivity: 0,
  filter: { enabled: true, equalization: false, flip: false },
  face: {
    enabled: true,
    detector: { enabled: true, modelPath: "blazeface.json", rotation: false, maxDetected: 20, minConfidence: 0.3, iouThreshold: 0.2, skipFrames: 0, return: false },
    mesh: { enabled: false },
    iris: { enabled: false },
    attention: { enabled: false },
    emotion: { enabled: false },
    antispoof: { enabled: false },
    liveness: { enabled: false },
    description: { enabled: true, modelPath: "faceres.json", skipFrames: 0, minConfidence: 0.1 },
  },
  body: { enabled: false },
  hand: { enabled: false },
  gesture: { enabled: false },
  segmentation: { enabled: false },
  object: { enabled: true, modelPath: "centernet.json", minConfidence: 0.3, iouThreshold: 0.4, maxDetected: 12, skipFrames: 0 },
});

/** Load the models once per page. */
export function init(base) {
  loading ??= (async () => {
    human = new Human(config(base));
    await human.load();
    return true;
  })();
  return loading;
}

/**
 * Detect people and faces.
 * Returns boxes as [x, y, w, h] in the input's own pixels.
 */
export async function detect(input, video = false, people = true) {
  if (!human) throw new Error("engine not ready");
  // For video, the heavier person detector can be skipped on some frames (people=false).
  const r = await human.detect(input, { cacheSensitivity: 0, object: { enabled: people } });
  if (r.error) throw new Error(String(r.error));
  return {
    faces: r.face.map((f) => ({ box: f.box, gender: f.gender, score: f.genderScore ?? 0 })),
    persons: r.object.filter((o) => o.label === "person").map((o) => ({ box: o.box, score: o.score })),
  };
}
