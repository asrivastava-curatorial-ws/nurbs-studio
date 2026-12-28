/**
 * How a script's worker stands still for an answer of the window (desktop shell only): it loads
 * the answer from an address that has none until the window hands it over (src-tauri/src/answers.rs).
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { isDesktop } from './index';

export const answersFrom = {
  /** The address answers are loaded from, to which the question's name is added; empty in a browser. */
  place: (): string => {
    if (!isDesktop) return '';
    try {
      return convertFileSrc('', 'nsask');
    } catch {
      return '';
    }
  },
  /** Nothing that was asked is waited for any longer: the script was stopped. */
  forget: (): void => {
    if (isDesktop) void invoke('forget_script').catch(() => undefined);
  },
};

/** Hands an answer over; one that cannot be handed over ends the waiting, so that no script stands still for ever. */
export const tellAnswer = (number: string, text: string): Promise<void> => invoke<void>('answer_script', { number, text }).catch(() => answersFrom.forget());
