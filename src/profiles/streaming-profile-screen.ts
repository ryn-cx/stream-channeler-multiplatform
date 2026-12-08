export interface ProfileButton {
  name: string;
  button: HTMLElement;
}

// TODO: Validate
/**
 * Some sites put each profile's name inside its profile button. On those sites, this returns each profile button.
 */
export function findProfileButtonsInside(profileButtonSelector: string, profileNameSelector: string): ProfileButton[] {
  const profileButtonElements = document.querySelectorAll<HTMLElement>(profileButtonSelector);
  return [...profileButtonElements].map((profileButtonElement) => {
    const profileName = profileButtonElement.querySelector(profileNameSelector)?.textContent?.trim();

    // Should be impossible unless the page's HTML changes.
    if (!profileName) {
      throw new Error(`A profile button matching ${profileButtonSelector} has no ${profileNameSelector}.`);
    }

    return { name: profileName, button: profileButtonElement };
  });
}

// TODO: Validate
/**
 * Some sites put each profile's name next to its profile button. On those sites, this returns each profile button.
 */
export function findProfileButtonsNextTo(profileButtonSelector: string, profileNameSelector: string): ProfileButton[] {
  const profileButtonElements = document.querySelectorAll<HTMLElement>(profileButtonSelector);
  return [...profileButtonElements].map((profileButtonElement) => {
    const profileName = profileButtonElement.parentElement?.querySelector(profileNameSelector)?.textContent?.trim();

    // Should be impossible unless the page's HTML changes.
    if (!profileName) {
      throw new Error(
        `The parent of a profile button matching ${profileButtonSelector} has no ${profileNameSelector}.`,
      );
    }

    return { name: profileName, button: profileButtonElement };
  });
}

/**
 * Returns the pinDigitInputs style pin input.
 */
export function findPinDigitInputs(pinDigitInputSelector: string): PinEntry | null {
  const pinDigitInputs = [...document.querySelectorAll<HTMLInputElement>(pinDigitInputSelector)];

  // Return null when on a page that is not the pin input screen.
  if (pinDigitInputs.length === 0) return null;

  return { kind: "pinDigitInputs", pinDigitInputs };
}

// TODO: Validate
/**
 * Returns the single field that matches pinInputSelector and takes the whole PIN, or null when the page is not a PIN
 * screen.
 */
export function findPinInput(pinInputSelector: string): PinEntry | null {
  const pinInput = document.querySelector<HTMLInputElement>(pinInputSelector);
  if (pinInput === null) return null;
  return { kind: "pinInput", pinInput };
}

// TODO: Validate
/**
 * Returns the single field that matches pinInputSelector together with the button that submits the PIN, or null when
 * the page is not a PIN screen. It is used on sites that wait for a button press after the whole PIN is typed.
 */
export function findPinInputWithSubmitButton(
  pinInputSelector: string,
  pinSubmitButtonSelector: string,
): PinEntry | null {
  const pinInput = document.querySelector<HTMLInputElement>(pinInputSelector);
  if (pinInput === null) return null;
  const pinSubmitButton = document.querySelector<HTMLElement>(pinSubmitButtonSelector) ?? undefined;
  return { kind: "pinInput", pinInput, pinSubmitButton };
}

export type PinEntry =
  // Multiple digits in a single field. Some sites also need pinSubmitButton pressed after the last digit.
  | { kind: "pinInput"; pinInput: HTMLInputElement; pinSubmitButton?: HTMLElement }
  // Multiple fields and one digit per field.
  | { kind: "pinDigitInputs"; pinDigitInputs: HTMLInputElement[] };
