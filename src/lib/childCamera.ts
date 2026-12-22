import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Camera consent for child sessions. Off until a carer turns it on in the
 * carer portal; the child is never asked, and the OS prompt alone is not
 * consent. Kept on this device only.
 */
const KEY = 'sg.child-camera';

/** Anything unreadable counts as "no". */
export const childCameraAllowed = async (): Promise<boolean> => {
  try { return (await AsyncStorage.getItem(KEY)) === 'on'; } catch { return false; }
};

export const setChildCameraAllowed = (on: boolean): Promise<void> =>
  on ? AsyncStorage.setItem(KEY, 'on') : AsyncStorage.removeItem(KEY);
