import type { MouseLighting, MouseLightingMode, MouseStatus } from "../mouse-types.ts";
import {
  encodeCommand,
  gearHubProfileFor,
  GEARHUB_VENDOR_ID,
  OPT0_DEBOUNCE,
  OPT0_FLAGS,
  OPT0_REPORT_RATE,
  OPT0_SLEEP_24G,
  OPT0_SLEEP_BT,
  REPORT_RATE_DECODE,
  REPORT_RATE_ENCODE,
  type GearHubProfile,
} from "@openmouse/protocol/gearhub";
import {
  AM30_DEBOUNCE_GEARS_MS,
  AM30_GET_BATTERY,
  AM30_GET_BLAST_MODE,
  AM30_OPT0_DEBOUNCE_24G,
  AM30_OPT0_DEBOUNCE_BT,
  AM30_OPT0_FLAG_RIPPLE,
  AM30_OPT0_LIGHT,
  AM30_OPT0_LIGHT_COLOR,
  AM30_OPT0_LIGHT_COLOR_2,
  AM30_OPT0_MOTION_SYNC,
  AM30_RECEIVER_BRIGHTNESS,
  AM30_RECEIVER_GET_LIGHT,
  AM30_RECEIVER_GET_LIGHT_SWITCH,
  AM30_RECEIVER_SET_LIGHT_SWITCH,
  AM30_RECEIVER_SPEEDS,
  AM30_SET_BLAST_MODE,
  AM30_SLEEP_NEVER,
  AM30_SLEEP_OPTIONS,
  am30DebounceGear,
  am30DebounceRaw,
  am30DecodeBattery,
  am30DecodeReceiverLight,
  am30EncodeReceiverLight,
  ANGRY_MIAO_PRODUCTS,
  ANGRY_MIAO_PROFILES,
} from "@openmouse/protocol/angry-miao";
import { GearHubHidClient } from "../gearhub/hid.ts";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Receiver light effects 1..8 in the vendor's order (always on, breathing, neon, light wave, ...). */
const RECEIVER_EFFECTS: readonly MouseLightingMode[] = [
  "Static", "Breathing single", "Neon", "Wave", "Marquee", "Ring", "Buffer", "Chase",
];

/**
 * Angry Miao Infinity (AM30). The mouse speaks GearHub-V5, so the GearHub
 * driver does the I/O and the relay. This client applies Angry Miao's settings
 * layout (`@openmouse/protocol/angry-miao`) and adds the battery read, motion
 * sync, Blast Mode, the mouse light and the receiver light.
 */
export class AngryMiaoHidClient extends GearHubHidClient {
  protected override stampOptionParam0Header = false;
  /** Last Blast Mode write; on SoC firmware 1.1.1 `E2` does not reflect it. */
  private blastMode: boolean | null = null;

  constructor(device: HIDDevice) {
    super(device, ANGRY_MIAO_PRODUCTS);
  }

  static override isSupported(device: HIDDevice): boolean {
    if (device.vendorId !== GEARHUB_VENDOR_ID || !ANGRY_MIAO_PRODUCTS.has(device.productId)) return false;
    const hasControl = (collections: readonly HIDCollectionInfo[]): boolean =>
      collections.some((c) => (c.usagePage === 0xffff && c.usage === 0x02) || hasControl(c.children ?? []));
    return hasControl(device.collections);
  }

  protected override profileFor(deviceId: number): GearHubProfile {
    return ANGRY_MIAO_PROFILES.get(deviceId) ?? gearHubProfileFor(deviceId);
  }

  override async setReportRate(hz: number): Promise<number> {
    const code = REPORT_RATE_ENCODE[hz];
    if (code === undefined || !this.supportedPollingRates.includes(hz)) {
      throw new Error(`Unsupported rate ${hz} Hz. Supported: ${this.supportedPollingRates.join(", ")}`);
    }
    // Keep the debounce stop, as the vendor app does: its raw bytes are per rate.
    const raw = (block: Uint8Array) => am30DebounceRaw(
      hz,
      am30DebounceGear(REPORT_RATE_DECODE[block[OPT0_REPORT_RATE]], block[OPT0_DEBOUNCE]),
    );
    await this.patchOptionParam0({
      [OPT0_REPORT_RATE]: code,
      [OPT0_DEBOUNCE]: (_, block) => raw(block).usb,
      [AM30_OPT0_DEBOUNCE_24G]: (_, block) => raw(block).rf,
      [AM30_OPT0_DEBOUNCE_BT]: (_, block) => raw(block).bt,
    });
    return hz;
  }

  override getDebounceMaxMs(): number {
    return Math.max(...AM30_DEBOUNCE_GEARS_MS);
  }

  override getDebounceOptions(): number[] {
    return [...AM30_DEBOUNCE_GEARS_MS].sort((a, b) => a - b);
  }

  /** One slider sets all three links, as in the vendor app. */
  override async setDebounceTime(ms: number): Promise<number> {
    const distance = AM30_DEBOUNCE_GEARS_MS.map((label) => Math.abs(label - ms));
    const gear = distance.indexOf(Math.min(...distance));
    const raw = (block: Uint8Array) => am30DebounceRaw(REPORT_RATE_DECODE[block[OPT0_REPORT_RATE]], gear);
    await this.patchOptionParam0({
      [OPT0_DEBOUNCE]: (_, block) => raw(block).usb,
      [AM30_OPT0_DEBOUNCE_24G]: (_, block) => raw(block).rf,
      [AM30_OPT0_DEBOUNCE_BT]: (_, block) => raw(block).bt,
    });
    return AM30_DEBOUNCE_GEARS_MS[gear];
  }

  override getSleepOptions(): number[] {
    return [...AM30_SLEEP_OPTIONS];
  }

  /** The vendor app edits each link's timer on its own, so only the current link's is written. */
  override async setSleepTimeout(seconds: number): Promise<number> {
    const s = Math.max(0, Math.min(0xffff, Math.round(seconds)));
    const raw = s === 0 ? AM30_SLEEP_NEVER : s;
    const offset = this.transport === "bluetooth" ? OPT0_SLEEP_BT : OPT0_SLEEP_24G;
    await this.patchOptionParam0({ [offset]: raw & 0xff, [offset + 1]: (raw >> 8) & 0xff });
    return s;
  }

  override async setRippleControl(enabled: boolean): Promise<boolean> {
    await this.patchOptionParam0({
      [OPT0_FLAGS]: (current) => enabled ? current | AM30_OPT0_FLAG_RIPPLE : current & ~AM30_OPT0_FLAG_RIPPLE,
    });
    return enabled;
  }

  /** The vendor app locks Left to Left Click so the mouse always keeps a primary click. */
  override async setButtonMapping(button: string, action: string): Promise<void> {
    return super.setButtonMapping(button, button === "Left" ? "Left Click" : action);
  }

  async setMotionSync(enabled: boolean): Promise<boolean> {
    await this.patchOptionParam0({ [AM30_OPT0_MOTION_SYNC]: enabled ? 1 : 0 });
    return enabled;
  }

  /** Angry Miao's "Blast Mode". */
  async setTurboMode(enabled: boolean): Promise<boolean> {
    await this.sendWrite(Uint8Array.from([AM30_SET_BLAST_MODE, enabled ? 1 : 0]));
    this.blastMode = enabled;
    return enabled;
  }

  private mouseLight(opt0: Uint8Array): MouseLighting {
    const rgb = opt0.subarray(AM30_OPT0_LIGHT_COLOR, AM30_OPT0_LIGHT_COLOR + 3);
    return {
      zone: "Mouse",
      modes: ["Off", "Static"],
      mode: opt0[AM30_OPT0_LIGHT] ? "Static" : "Off",
      color: `#${Array.from(rgb, (b) => b.toString(16).padStart(2, "0")).join("")}`,
      color2: null,
      colorModes: ["Static"],
      dualColorModes: [],
      reactiveModes: [],
      speeds: [],
      speed: null,
    };
  }

  /** The vendor's mouse light panel writes its one colour into both RGB slots. */
  async setLighting(
    lighting: Pick<MouseLighting, "mode" | "color"> & Partial<Pick<MouseLighting, "zone" | "speed" | "brightness">>,
  ): Promise<MouseLighting> {
    if (lighting.zone === "Receiver") return this.setReceiverLight(lighting);
    if (lighting.mode !== "Off" && lighting.mode !== "Static") {
      throw new Error(`Unsupported lighting mode: ${lighting.mode}.`);
    }
    const overrides: Record<number, number> = { [AM30_OPT0_LIGHT]: lighting.mode === "Static" ? 1 : 0 };
    if (lighting.mode === "Static" && lighting.color) {
      const match = /^#?([0-9a-f]{6})$/i.exec(lighting.color);
      if (!match) throw new Error(`Invalid lighting colour: ${lighting.color}.`);
      const value = parseInt(match[1], 16);
      [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff].forEach((byte, i) => {
        overrides[AM30_OPT0_LIGHT_COLOR + i] = byte;
        overrides[AM30_OPT0_LIGHT_COLOR_2 + i] = byte;
      });
    }
    await this.patchOptionParam0(overrides);
    return this.mouseLight(await this.getOptionParam0());
  }

  /** Commands for the receiver itself: straight to it, never relayed to the mouse. */
  private receiverCommand(packet: Uint8Array, expectReply: boolean): Promise<Uint8Array | null> {
    return this.enqueue(async () => {
      await this.open();
      await this.rawSend(packet);
      await delay(10);
      return expectReply ? this.verifyReply(await this.rawRead(), packet[0], true) : null;
    });
  }

  private async readReceiverLight(): Promise<MouseLighting> {
    const light = await this.receiverCommand(encodeCommand([AM30_RECEIVER_GET_LIGHT]), true);
    const power = await this.receiverCommand(encodeCommand([AM30_RECEIVER_GET_LIGHT_SWITCH]), true);
    const decoded = am30DecodeReceiverLight(light!, power!);
    return {
      zone: "Receiver",
      modes: ["Off", ...RECEIVER_EFFECTS],
      mode: decoded.enabled ? RECEIVER_EFFECTS[decoded.effect - 1] : "Off",
      color: decoded.color,
      color2: null,
      // The vendor panel hides the colour for neon and the speed for always on.
      colorModes: RECEIVER_EFFECTS.filter((mode) => mode !== "Neon"),
      dualColorModes: [],
      reactiveModes: RECEIVER_EFFECTS.filter((mode) => mode !== "Static"),
      speeds: [...AM30_RECEIVER_SPEEDS],
      speed: decoded.speed,
      brightness: decoded.brightness,
      brightnessLevels: [...AM30_RECEIVER_BRIGHTNESS],
    };
  }

  private async setReceiverLight(
    lighting: Pick<MouseLighting, "mode" | "color"> & Partial<Pick<MouseLighting, "speed" | "brightness">>,
  ): Promise<MouseLighting> {
    if (this.transport !== "dongle") throw new Error("The receiver light needs the 2.4 GHz receiver.");
    if (lighting.mode !== "Off") {
      const effect = lighting.mode ? RECEIVER_EFFECTS.indexOf(lighting.mode) + 1 : 0;
      if (effect < 1) throw new Error(`Unsupported receiver light effect: ${lighting.mode}.`);
      await this.receiverCommand(am30EncodeReceiverLight({
        effect,
        speed: lighting.speed ?? 1,
        brightness: lighting.brightness ?? 100,
        color: lighting.color ?? "#ffffff",
      }), false);
      await delay(30);
    }
    await this.receiverCommand(encodeCommand([AM30_RECEIVER_SET_LIGHT_SWITCH, lighting.mode === "Off" ? 0 : 1]), false);
    return this.readReceiverLight();
  }

  override async readStatus(): Promise<MouseStatus> {
    const status = await super.readStatus();
    const opt0 = this.lastOptionParam0;

    // On the receiver, GearHub's status battery byte is the receiver's own; the mouse reports through D6.
    let battery: ReturnType<typeof am30DecodeBattery> = { percent: null, state: "Unknown" };
    try { battery = am30DecodeBattery(await this.command([AM30_GET_BATTERY])); } catch { /* Optional. */ }
    let turboMode: boolean | undefined;
    try {
      turboMode = this.blastMode ?? (await this.command([AM30_GET_BLAST_MODE]))[1] === 1;
    } catch { /* Optional: the switch stays hidden. */ }
    let receiverLight: MouseLighting | undefined;
    if (this.transport === "dongle") {
      try { receiverLight = await this.readReceiverLight(); } catch { /* Optional: the zone stays hidden. */ }
    }
    const mouseLight = opt0 ? this.mouseLight(opt0) : undefined;

    return {
      ...status,
      ui: status.ui && { ...status.ui, hideAdvancedLighting: true, separateLightingZones: true },
      batteryPercent: battery.percent,
      batteryState: battery.state,
      ...(opt0 ? {
        debounceMs: AM30_DEBOUNCE_GEARS_MS[am30DebounceGear(REPORT_RATE_DECODE[opt0[OPT0_REPORT_RATE]], opt0[OPT0_DEBOUNCE])],
        rippleControl: (opt0[OPT0_FLAGS] & AM30_OPT0_FLAG_RIPPLE) !== 0,
        sleepTimeout: status.sleepTimeout === AM30_SLEEP_NEVER ? 0 : status.sleepTimeout,
        motionSync: opt0[AM30_OPT0_MOTION_SYNC] === 1,
        lighting: mouseLight,
      } : {}),
      ...(receiverLight ? { lightingZones: [...(mouseLight ? [mouseLight] : []), receiverLight] } : {}),
      ...(turboMode !== undefined ? { turboMode } : {}),
      ...(status.buttonMappings ? { fixedButtons: ["Left"] } : {}),
    };
  }
}
