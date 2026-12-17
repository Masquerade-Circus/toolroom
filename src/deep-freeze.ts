export function deepFreeze(obj: any, freezeClassInstances: boolean = false, seen = new WeakSet()): any {
  if (obj === null || typeof obj !== "object" || seen.has(obj) || Object.isFrozen(obj)) {
    return obj;
  }

  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0, l = obj.length; i < l; i++) {
      deepFreeze(obj[i], freezeClassInstances, seen);
    }
  } else {
    const props = Reflect.ownKeys(obj);
    for (let i = 0, l = props.length; i < l; i++) {
      deepFreeze(obj[props[i]], freezeClassInstances, seen);
    }

    // If the object is an instance of a class (not a plain object or array) we need to freeze the prototype
    if (freezeClassInstances) {
      const proto = Object.getPrototypeOf(obj);
      if (proto && proto !== Object.prototype) {
        deepFreeze(proto, freezeClassInstances, seen);
      }
    }
  }

  Object.freeze(obj);

  return obj;
}

export function deepCloneUnfreeze<T>(obj: T, cloneClassInstances = false, seen = new WeakMap()): T {
  if (typeof obj === "undefined" || obj === null || typeof obj !== "object") {
    return obj;
  }

  if (seen.has(obj)) {
    return seen.get(obj);
  }

  let clone: any;

  switch (true) {
    case Array.isArray(obj): {
      clone = [];
      seen.set(obj, clone);
      for (let i = 0, l = obj.length; i < l; i++) {
        clone[i] = deepCloneUnfreeze(obj[i], cloneClassInstances, seen);
      }
      return clone;
    }
    case obj instanceof Date: {
      clone = new Date(obj.getTime());
      seen.set(obj, clone);
      return clone;
    }
    case obj instanceof RegExp: {
      clone = new RegExp(obj.source, obj.flags);
      seen.set(obj, clone);
      return clone;
    }
    case obj instanceof Map: {
      clone = new Map();
      seen.set(obj, clone);
      for (const [key, value] of obj.entries()) {
        clone.set(
          deepCloneUnfreeze(key, cloneClassInstances, seen),
          deepCloneUnfreeze(value, cloneClassInstances, seen)
        );
      }
      return clone;
    }
    case obj instanceof Set: {
      clone = new Set();
      seen.set(obj, clone);
      for (const value of obj.values()) {
        clone.add(deepCloneUnfreeze(value, cloneClassInstances, seen));
      }
      return clone;
    }
    case obj instanceof ArrayBuffer: {
      clone = obj.slice(0);
      seen.set(obj, clone);
      return clone;
    }
    // TypedArrays and DataView
    case ArrayBuffer.isView(obj): {
      clone = new (obj as any).constructor(obj.buffer.slice(0));
      seen.set(obj, clone);
      return clone;
    }
    // Node.js Buffer
    case typeof Buffer !== "undefined" && obj instanceof Buffer: {
      clone = Buffer.from(obj);
      seen.set(obj, clone);
      return clone;
    }
    case obj instanceof Error: {
      clone = new (obj as any).constructor(obj.message);
      seen.set(obj, clone);
      break;
    }
    // Non clonable objects
    case obj instanceof Promise || obj instanceof WeakMap || obj instanceof WeakSet: {
      clone = obj;
      seen.set(obj, clone);
      return clone;
    }
    // Instance of a class
    case obj.constructor && obj.constructor !== Object: {
      if (!cloneClassInstances) {
        clone = obj;
        seen.set(obj, clone);
        return clone;
      }
      clone = Object.create(Object.getPrototypeOf(obj));
      seen.set(obj, clone);
      break;
    }

    // Plain objects
    default: {
      clone = {};
      seen.set(obj, clone);

      const keys = Reflect.ownKeys(obj);
      for (let i = 0, l = keys.length; i < l; i++) {
        const key = keys[i];
        clone[key as string] = deepCloneUnfreeze((obj as any)[key as string], cloneClassInstances, seen);
      }
      return clone;
    }
  }

  const descriptors = Object.getOwnPropertyDescriptors(obj);
  for (const key of Reflect.ownKeys(descriptors)) {
    const descriptor = descriptors[key as string];
    if ("value" in descriptor) {
      descriptor.value = deepCloneUnfreeze(descriptor.value, cloneClassInstances, seen);
    }
    Object.defineProperty(clone, key, descriptor);
  }

  return clone;
}

type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

type CloneState = {
  copies: WeakMap<object, object>;
  pending: { source: object; copy: object }[];
};

function copyValue({ source, state }: { source: unknown; state: CloneState }): unknown {
  if (typeof source === "function") {
    throw new TypeError("deepCloneFreeze does not support functions");
  }
  // document.all reports an "undefined" typeof, but Object() preserves its identity.
  if (typeof source === "undefined" && Object(source) === source) {
    throw new TypeError("deepCloneFreeze only supports arrays and plain objects");
  }
  if (source === null || typeof source !== "object") {
    return source;
  }

  const existing = state.copies.get(source);
  if (existing) {
    return existing;
  }

  let copy: object;
  if (Array.isArray(source)) {
    copy = [];
  } else {
    const prototype: object | null = Object.getPrototypeOf(source);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("deepCloneFreeze only supports arrays and plain objects");
    }
    copy = Object.create(prototype);
  }

  state.copies.set(source, copy);
  state.pending.push({ source, copy });
  return copy;
}

/** Copies a graph of primitives, arrays, and plain objects, then freezes the copy. */
export function deepCloneFreeze<T>(value: T): DeepReadonly<T> {
  const state: CloneState = { copies: new WeakMap(), pending: [] };
  const result = copyValue({ source: value, state });
  while (state.pending.length > 0) {
    const { source, copy } = state.pending.pop()!;
    for (const key of Reflect.ownKeys(source)) {
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        throw new TypeError("deepCloneFreeze only supports data properties");
      }
      descriptor.value = copyValue({ source: descriptor.value, state });
      Object.defineProperty(copy, key, descriptor);
    }
    Object.freeze(copy);
  }

  return result as DeepReadonly<T>;
}
