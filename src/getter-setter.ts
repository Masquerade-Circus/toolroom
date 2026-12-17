// Dot notation: get(obj, 'a.b.c' ) === obj.a.b.c
// get(obj, 'a.0.c') === obj.a[0].c
export function get(obj: unknown, path: string, defaultValue?: unknown) {
  if (!path || typeof path !== "string" || !obj || typeof obj !== "object") {
    return defaultValue;
  }

  const result = path.split(".").reduce((acc: any, part) => acc && acc?.[part], obj);

  if (typeof result === "undefined") {
    return defaultValue ?? null;
  }

  return result;
}

function hasReservedSegment(parts: string[]): boolean {
  // Check for prototype-related keys anywhere in the path before traversal,
  // so a rejected path cannot leave partially created containers.
  return parts.some((part) => part === "__proto__" || part === "constructor" || part === "prototype");
}

// 2 ** 32 - 1 is a valid array length, but not an array index.
const ARRAY_INDEX_LIMIT = 4294967295;

function createPathContainer(nextSegment: string): object {
  const index = Number(nextSegment);
  // Require the canonical decimal spelling so keys such as "01" remain text keys.
  return Number.isInteger(index) && index >= 0 && index < ARRAY_INDEX_LIMIT && String(index) === nextSegment ? [] : {};
}

// Dot notation: set(obj, 'a.b.c', value) === obj.a.b.c = value
// set(obj, 'a.0.c', value) === obj.a[0].c = value
export function set(obj: any, path: string, value: any) {
  if (!path || typeof path !== "string" || !obj || typeof obj !== "object") {
    return;
  }

  const parts = path.split(".");
  if (hasReservedSegment(parts)) {
    throw new TypeError("set does not accept reserved path segments");
  }

  const last = parts.pop();

  if (!last) {
    return;
  }

  let target = obj;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!target[part]) {
      target[part] = createPathContainer(parts[i + 1] ?? last);
    }
    target = target[part];
  }

  target[last] = value;
}

export function getOrCreate<K, V>(map: Map<K, V>, key: K, defaultValue: V): V;
export function getOrCreate<K extends object, V>(map: WeakMap<K, V>, key: K, defaultValue: V): V;
export function getOrCreate<T extends object>(
  obj: T extends Map<any, any> | WeakMap<any, any> ? never : T,
  path: string,
  defaultValue: unknown
): unknown;
export function getOrCreate(obj: object, pathOrKey: unknown, defaultValue: unknown): unknown {
  if (obj === null || typeof obj !== "object") {
    throw new TypeError("getOrCreate requires an object or a collection");
  }

  // eslint-disable-next-line sonarjs/no-nested-conditional
  const collection = obj instanceof Map ? Map.prototype : obj instanceof WeakMap ? WeakMap.prototype : null;
  if (collection) {
    if (
      collection === WeakMap.prototype &&
      (pathOrKey === null || (typeof pathOrKey !== "object" && typeof pathOrKey !== "function"))
    ) {
      throw new TypeError("getOrCreate requires an object or function WeakMap key");
    }
    if (collection.has.call(obj, pathOrKey as object)) {
      return collection.get.call(obj, pathOrKey as object);
    }
    collection.set.call(obj, pathOrKey as object, defaultValue);
    return defaultValue;
  }

  if (typeof pathOrKey !== "string" || pathOrKey.length === 0) {
    throw new TypeError("getOrCreate requires a non-empty path for objects");
  }
  const parts = pathOrKey.split(".");
  if (hasReservedSegment(parts)) {
    throw new TypeError("getOrCreate does not accept reserved path segments");
  }

  let target = obj;
  for (let i = 0; i < parts.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(target, parts[i]);
    if (!descriptor) {
      // Construct the missing branch before linking it to the existing object.
      let branch = defaultValue;
      for (let j = parts.length - 1; j >= i; j--) {
        const parent = j === i ? target : createPathContainer(parts[j]);
        Object.defineProperty(parent, parts[j], {
          value: branch,
          configurable: true,
          enumerable: true,
          writable: true
        });
        branch = parent;
      }
      return defaultValue;
    }

    if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      throw new TypeError("getOrCreate requires data properties along the path");
    }
    const value: unknown = descriptor.value;
    if (i === parts.length - 1) {
      return value;
    }
    if (value === null || (typeof value !== "object" && typeof value !== "function")) {
      throw new TypeError("getOrCreate cannot traverse a non-container value");
    }
    target = value;
  }
}
