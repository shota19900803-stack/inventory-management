import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";

// JAN（EAN-13）専用に絞り、試行間隔を短くして読み取りやすくする。
// 以前は全形式を500ms間隔で試していたため、iPhoneでもなかなか読めなかった。
export function createJanReader() {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 100,
    delayBetweenScanSuccess: 500,
  } as any);
}

// 高解像度＋連続オートフォーカスを要求する（対応していない端末では無視される）。
export const janCameraConstraints: MediaStreamConstraints = {
  video: {
    facingMode: { ideal: "environment" },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    frameRate: { ideal: 30 },
    advanced: [{ focusMode: "continuous" } as any],
  } as MediaTrackConstraints,
};
