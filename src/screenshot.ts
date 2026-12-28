import { Platform, Share } from 'react-native';
import { logger } from './logger';

export interface ScreenshotProvider {
  /** Capture the screen and return the image's file URI */
  capture: () => Promise<string>;
  /** Share the image. Default: the share sheet on iOS; needed on Android */
  share?: (uri: string) => Promise<unknown>;
}

let provider: ScreenshotProvider | null = null;

/**
 * Add a screenshot button to the debug console. Capturing the screen needs
 * native code, so bring a library such as react-native-view-shot.
 */
export function setScreenshotProvider(value: ScreenshotProvider | null): void {
  provider = value;
}

export function hasScreenshotProvider(): boolean {
  return provider !== null;
}

export function canShareScreenshot(): boolean {
  return Boolean(provider?.share) || Platform.OS === 'ios';
}

/** Capture the screen and add it to the logs. */
export async function takeScreenshot(): Promise<string | null> {
  if (!provider || !logger.isEnabled()) return null;
  try {
    const uri = await provider.capture();
    logger.screenshot(uri);
    return uri;
  } catch (error) {
    logger.error('Screenshot failed', error);
    return null;
  }
}

export async function shareScreenshot(uri: string): Promise<void> {
  try {
    await (provider?.share ? provider.share(uri) : Share.share({ url: uri } as any));
  } catch {
    // Dismissed or unavailable
  }
}
