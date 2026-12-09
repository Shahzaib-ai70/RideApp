export type NativeFilePart = {
  uri: string;
  name: string;
  type: string;
  bytes: () => Promise<Uint8Array<ArrayBuffer>>;
};

export function createNativeFilePart(
  uri: string,
  readBytes: () => Promise<Uint8Array<ArrayBuffer>>,
  name: string,
  type: string,
): NativeFilePart {
  return {
    uri,
    name,
    type,
    bytes: readBytes,
  };
}
