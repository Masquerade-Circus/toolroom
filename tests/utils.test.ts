import { describe, expect, test as it } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as toolroom from "toolroom";

const {
  deepCloneFreeze,
  deepCloneUnfreeze,
  deepFreeze,
  ensureIn,
  get,
  getOrCreate,
  hasChanged,
  hasPattern,
  hasProperty,
  isFiniteNumber,
  isNodeJs,
  isPlainObject,
  isRecordOf,
  isString,
  isThenable,
  set,
} = toolroom;

describe("toolroom", () => {
  describe("get", () => {
    it("should respect falsy default values", () => {
      const value = { profile: { name: "Arya" } };

      expect(get(value, "profile.age", 0)).toEqual(0);
      expect(get(value, "profile.enabled", false)).toEqual(false);
      expect(get(value, "profile.title", "")).toEqual("");
    });

    it("should return null for missing paths when no default value exists", () => {
      expect(get({ profile: { name: "Arya" } }, "profile.age")).toEqual(null);
    });

    it("should read a nested value through an existing array index", () => {
      expect(get({ users: [{ name: "Arya" }] }, "users.0.name", "unknown")).toBe("Arya");
    });

    it("should still read inherited values without creating own properties", () => {
      const target = Object.create({ ui: { theme: "light" } });

      expect(get(target, "ui.theme", "dark")).toBe("light");
      expect(Object.getOwnPropertyDescriptor(target, "ui")).toBeUndefined();
    });
  });

  describe("set", () => {
    it("should throw TypeError for reserved path segments without modifying the target", () => {
      for (const segment of ["__proto__", "constructor", "prototype"]) {
        const existing = Object.create(null);
        const target = { existing };

        expect(() => set(target, `existing.${segment}`, "dark"), `${segment} at the leaf`).toThrow(TypeError);
        expect(() => set(target, `missing.${segment}`, "dark"), `${segment} after a missing segment`).toThrow(TypeError);

        expect(Reflect.ownKeys(existing), segment).toEqual([]);
        expect(Object.getOwnPropertyDescriptor(target, "missing"), segment).toBeUndefined();

        const nested = { theme: "light" };
        Object.defineProperty(existing, segment, { value: nested });
        expect(() => set(target, `existing.${segment}.theme`, "dark"), `${segment} in the middle`).toThrow(TypeError);
        expect(nested.theme, segment).toBe("light");
      }
    });

    it("should create intermediate objects for nested paths", () => {
      const target: Record<string, unknown> = {};

      set(target, "profile.house.name", "Stark");

      expect(target).toEqual({ profile: { house: { name: "Stark" } } });
    });

    it("should still create an object over a falsy intermediate on a text path", () => {
      const target: { ui: { theme: string } | null } = { ui: null };

      set(target, "ui.theme", "dark");

      expect(target.ui?.theme).toBe("dark");
    });

    it("should overwrite the existing leaf in place", () => {
      const ui = { theme: "light" };
      const target = { ui };

      set(target, "ui.theme", "dark");

      expect(target.ui).toBe(ui);
      expect(ui.theme).toBe("dark");
    });
  });

  describe("getOrCreate", () => {
    it("should reject reserved segments without creating a path", () => {
      expect(typeof getOrCreate).toBe("function");

      for (const segment of ["__proto__", "constructor", "prototype"]) {
        const target: object = Object.create(null);

        expect(() => getOrCreate(target, `ui.${segment}`, "dark"), segment).toThrow();
        expect(Reflect.ownKeys(target), segment).toEqual([]);
      }
    });

    it("should reject an existing non-container intermediate without replacing it", () => {
      expect(typeof getOrCreate).toBe("function");

      for (const value of [null, void 0, false, 0, "", "light"]) {
        const ui = { settings: value };
        const target = { ui };
        const label = `${typeof value}: ${String(value)}`;

        expect(() => getOrCreate(target, "ui.settings.theme", "dark"), label).toThrow(TypeError);
        expect(target.ui, label).toBe(ui);
        expect(Object.getOwnPropertyDescriptor(ui, "settings"), label).toBeDefined();
        expect(ui.settings, label).toBe(value);
      }
    });

    it("should reject an accessor intermediate without invoking or replacing it", () => {
      expect(typeof getOrCreate).toBe("function");
      let reads = 0;
      let writes = 0;
      const ui = {};
      const getUi = () => {
        reads += 1;
        return ui;
      };
      const setUi = () => {
        writes += 1;
      };
      const target = Object.defineProperty({}, "ui", { get: getUi, set: setUi, configurable: true });

      expect(() => getOrCreate(target, "ui.theme", "dark")).toThrow(TypeError);
      expect(Object.getOwnPropertyDescriptor(target, "ui")?.get).toBe(getUi);
      expect(Object.getOwnPropertyDescriptor(target, "ui")?.set).toBe(setUi);
      expect(Reflect.ownKeys(ui)).toEqual([]);
      expect(reads).toBe(0);
      expect(writes).toBe(0);
    });

    it("should reject an accessor leaf without invoking or replacing it", () => {
      let reads = 0;
      const readTheme = () => {
        reads += 1;
        return "light";
      };
      const target = { ui: Object.defineProperty({}, "theme", { get: readTheme, configurable: true }) };

      expect(() => getOrCreate(target, "ui.theme", "dark")).toThrow(TypeError);
      expect(Object.getOwnPropertyDescriptor(target.ui, "theme")?.get).toBe(readTheme);
      expect(reads).toBe(0);
    });

    it("should reject writing a branch to a non-extensible container without changing it", () => {
      const ui = Object.preventExtensions({ theme: "dark" });
      const target = { ui };

      expect(() => getOrCreate(target, "ui.colors.0.name", "blue")).toThrow(TypeError);
      expect(target.ui).toBe(ui);
      expect(Reflect.ownKeys(ui)).toEqual(["theme"]);
      expect(ui.theme).toBe("dark");
    });

    it("should reject WeakMap keys outside the object and function contract", () => {
      expect(typeof getOrCreate).toBe("function");
      const cache = new WeakMap<object, string>();

      for (const key of ["ui", Symbol("ui")]) {
        expect(() => Reflect.apply(getOrCreate, null, [cache, key, "dark"]), String(key)).toThrow();
        expect(Reflect.apply(WeakMap.prototype.has, cache, [key]), String(key)).toBe(false);
      }
    });

    it("should preserve own data leaves even when their value is undefined or falsy", () => {
      for (const value of [void 0, null, false, 0, "", "light"]) {
        const target = { ui: Object.defineProperty({}, "theme", { value, writable: true, configurable: true }) };
        const label = `${typeof value}: ${String(value)}`;

        expect(getOrCreate(target, "ui.theme", "dark"), label).toBe(value);
        expect(Object.getOwnPropertyDescriptor(target.ui, "theme"), label).toBeDefined();
        expect(Object.getOwnPropertyDescriptor(target.ui, "theme")?.value, label).toBe(value);
      }
    });

    it("should create an own leaf even when the direct default is undefined", () => {
      const target = { ui: {} };

      expect(getOrCreate(target, "ui.theme", void 0)).toBeUndefined();
      expect(Object.getOwnPropertyDescriptor(target.ui, "theme")).toBeDefined();
      expect(Reflect.get(target.ui, "theme")).toBeUndefined();
    });

    it("should create an own path without reusing inherited data", () => {
      const parent = { ui: { theme: "light" } };
      const target: { ui: { theme: string } } = Object.create(parent);

      expect(getOrCreate(target, "ui.theme", "dark")).toBe("dark");
      expect(Object.getOwnPropertyDescriptor(target, "ui")?.value).toBe(target.ui);
      expect(target.ui).not.toBe(parent.ui);
      expect(target.ui.theme).toBe("dark");
      expect(parent.ui.theme).toBe("light");
    });

    it("should create a missing object path with the function default itself", () => {
      let calls = 0;
      const theme = () => {
        calls += 1;
        return "dark";
      };
      const target: { ui?: { theme: () => string } } = {};

      expect(getOrCreate(target, "ui.theme", theme)).toBe(theme);
      expect(target.ui?.theme).toBe(theme);
      expect(calls).toBe(0);
    });

    it("should use literal Map keys and preserve entries whose value is undefined", () => {
      let calls = 0;
      const theme = () => {
        calls += 1;
        return "dark";
      };
      const cache = new Map<string, (() => string) | undefined>([["ui.locale", void 0]]);

      expect(getOrCreate(cache, "ui.locale", theme)).toBeUndefined();
      expect(cache.has("ui.locale")).toBe(true);
      expect(cache.get("ui.locale")).toBeUndefined();
      expect(getOrCreate(cache, "ui.theme", theme)).toBe(theme);
      expect(cache.get("ui.theme")).toBe(theme);
      expect(calls).toBe(0);
    });

    it("should use object and function WeakMap keys and preserve present undefined entries", () => {
      let calls = 0;
      const theme = () => {
        calls += 1;
        return "dark";
      };
      const ui = {};
      const view = () => "ui";
      const cache = new WeakMap<object, (() => string) | undefined>([[ui, void 0]]);

      expect(getOrCreate(cache, ui, theme)).toBeUndefined();
      expect(cache.has(ui)).toBe(true);
      expect(cache.get(ui)).toBeUndefined();
      expect(getOrCreate(cache, view, theme)).toBe(theme);
      expect(cache.get(view)).toBe(theme);
      expect(calls).toBe(0);
    });
  });

  for (const { name, write } of [
    { name: "set", write: set },
    { name: "getOrCreate", write: getOrCreate },
  ]) {
    describe(`${name} path containers`, () => {
      it("should treat non-index segments as text when creating containers", () => {
        for (const key of ["01", "-1", "1e2", "1\n", "4294967295"]) {
          const target: { items?: Record<string, string> } = {};

          write(target, `items.${key}`, "Needle");

          expect(Array.isArray(target.items), key).toBe(false);
          expect(target.items?.[key], key).toBe("Needle");
        }
      });

      it("should keep existing objects and arrays in place", () => {
        const byIndex: Record<string, string> = {};
        const list: { name: string }[] = [];
        const target = { byIndex, list };

        write(target, "byIndex.0", "Needle");
        write(target, "list.0.name", "Arya");

        expect(target.byIndex).toBe(byIndex);
        expect(target.byIndex["0"]).toBe("Needle");
        expect(target.list).toBe(list);
        expect(list[0]?.name).toBe("Arya");
      });

      it("should create an array at a missing segment and keep skipped indices as holes", () => {
        for (const index of [0, 2]) {
          const target: { items?: { name: string }[] } = {};
          const label = `index ${index}`;

          write(target, `items.${index}.name`, "Arya");

          expect(Array.isArray(target.items), label).toBe(true);
          expect(target.items?.length, label).toBe(index + 1);
          expect(target.items?.[index]?.name, label).toBe("Arya");
          for (let skipped = 0; skipped < index; skipped += 1) {
            expect(Object.getOwnPropertyDescriptor(target.items!, skipped), `hole at ${skipped}`).toBeUndefined();
          }
        }
      });

      it("should recognize the largest valid array index when creating a container", () => {
        const target: { items?: string[] } = {};

        write(target, "items.4294967294", "Needle");

        expect(Array.isArray(target.items)).toBe(true);
        expect(target.items?.length).toBe(4294967295);
        expect(target.items?.[4294967294]).toBe("Needle");
      });
    });
  }

  describe("hasChanged", () => {
    it("should return false for the same object reference", () => {
      const value = { name: "Arya" };

      expect(hasChanged(value, value)).toEqual(false);
    });

    it("should detect arrays with different lengths", () => {
      expect(hasChanged(["Arya"], ["Arya", "Sansa"])).toEqual(true);
    });

    it("should detect arrays with different values", () => {
      expect(hasChanged(["Arya", "Bran"], ["Arya", "Sansa"])).toEqual(true);
    });

    it("should detect objects with missing or extra own keys", () => {
      expect(hasChanged({ name: "Arya" }, { name: "Arya", title: "No One" })).toEqual(true);
      expect(hasChanged({ name: "Arya", title: "No One" }, { name: "Arya" })).toEqual(true);
    });

    it("should compare equivalent cyclic objects without overflowing", () => {
      const prev: { name: string; self?: unknown } = { name: "Arya" };
      const current: { name: string; self?: unknown } = { name: "Arya" };
      prev.self = prev;
      current.self = current;

      expect(hasChanged(prev, current)).toEqual(false);
    });

    it("should detect differences inside cyclic objects", () => {
      const prev: { profile: { name: string }; self?: unknown } = { profile: { name: "Arya" } };
      const current: { profile: { name: string }; self?: unknown } = { profile: { name: "Sansa" } };
      prev.self = prev;
      current.self = current;

      expect(hasChanged(prev, current)).toEqual(true);
    });

    it("should handle different cyclic topologies without overflowing", () => {
      const prev: { name: string; next?: unknown } = { name: "Arya" };
      const current: { name: string; next?: unknown } = { name: "Arya" };
      const currentNext: { name: string; next?: unknown } = { name: "Arya" };
      prev.next = prev;
      current.next = currentNext;
      currentNext.next = current;

      expect(typeof hasChanged(prev, current)).toEqual("boolean");
    });

    it("should compare own enumerable keys without treating prototypes as a special contract", () => {
      class Previous {
        value = 1;
      }
      class Current {
        value = 1;
      }

      expect(hasChanged(new Previous(), new Current())).toEqual(false);
    });

    it("should compare own enumerable keys instead of inherited enumerable keys", () => {
      const inherited: { inherited?: unknown } = {};
      inherited.inherited = inherited;
      const prev = Object.create(inherited);
      const current = Object.create(inherited);
      prev.own = "same";
      current.own = "same";

      expect(hasChanged(prev, current)).toEqual(false);
    });
  });

  describe("deepFreeze", () => {
    it("should handle cycles without throwing", () => {
      const value: { name: string; self?: unknown } = { name: "Arya" };
      value.self = value;

      expect(() => deepFreeze(value)).not.toThrow();
      expect(Object.isFrozen(value)).toEqual(true);
    });
  });

  describe("deepCloneUnfreeze", () => {
    it("should preserve cycles", () => {
      const value: { name: string; self?: unknown } = { name: "Arya" };
      value.self = value;
      deepFreeze(value);

      const clone = deepCloneUnfreeze(value);

      expect(clone).not.toBe(value);
      expect(clone.self).toBe(clone);
      expect(Object.isFrozen(clone)).toEqual(false);
    });

    it("should clone Date, Map, and Set values", () => {
      const date = new Date("2024-01-01T00:00:00.000Z");
      const mapValue = { name: "Arya" };
      const setValue = { name: "Sansa" };
      const value = {
        date,
        map: new Map([["profile", mapValue]]),
        set: new Set([setValue]),
      };

      const clone = deepCloneUnfreeze(value);

      expect(clone.date).not.toBe(date);
      expect(clone.date.getTime()).toEqual(date.getTime());
      expect(clone.map).not.toBe(value.map);
      expect(clone.map.get("profile")).toEqual(mapValue);
      expect(clone.map.get("profile")).not.toBe(mapValue);
      expect(clone.set).not.toBe(value.set);
      expect([...clone.set][0]).toEqual(setValue);
      expect([...clone.set][0]).not.toBe(setValue);
    });

    it("should not clone class instances unless requested", () => {
      class Profile {
        name = "Arya";
      }
      const profile = new Profile();
      const value = { profile };

      const clone = deepCloneUnfreeze(value);

      expect(clone).not.toBe(value);
      expect(clone.profile).toBe(profile);
    });
  });

  describe("deepCloneFreeze", () => {
    it("should reject unsupported values at the root and inside the input graph", () => {
      class Profile {
        name = "Arya";
      }

      const unsupported = [
        { label: "Map", value: new Map() },
        { label: "Set", value: new Set() },
        { label: "Promise", value: Promise.resolve("Arya") },
        { label: "class instance", value: new Profile() },
        { label: "Date", value: new Date(0) },
        { label: "typed array", value: new Uint8Array(1) },
        { label: "function", value: () => "Arya" },
      ];

      expect(typeof deepCloneFreeze).toBe("function");
      for (const { label, value } of unsupported) {
        const profile = { name: "Sansa" };
        const items = [profile, value];
        const input = { profile, items };

        expect(() => deepCloneFreeze(value), `${label} at root`).toThrow(TypeError);
        expect(() => deepCloneFreeze(input), `${label} in nested array`).toThrow(TypeError);
        expect(Object.isFrozen(input), label).toBe(false);
        expect(Object.isFrozen(items), label).toBe(false);
        expect(Object.isFrozen(profile), label).toBe(false);
        expect(Object.isFrozen(value), label).toBe(false);
        expect(input.items, label).toBe(items);
        expect(items[0], label).toBe(profile);
        expect(items[1], label).toBe(value);
        expect(profile.name, label).toBe("Sansa");
      }
    });

    it("should reject accessor properties without reading them or freezing the input", () => {
      let reads = 0;
      const profile = { name: "Arya" };
      const input = { profile };
      const key = Symbol("alias");
      Object.defineProperty(profile, key, {
        get() {
          reads += 1;
          return "No One";
        },
        configurable: true,
      });

      expect(typeof deepCloneFreeze).toBe("function");
      expect(() => deepCloneFreeze(input)).toThrow(TypeError);
      expect(reads).toBe(0);
      expect(Object.isFrozen(input)).toBe(false);
      expect(Object.isFrozen(profile)).toBe(false);
      expect(input.profile).toBe(profile);
      expect(profile.name).toBe("Arya");
    });

    it("should copy array subclasses without retaining their inherited methods", () => {
      class Items extends Array<{ name: string }> {
        count() {
          return this.length;
        }
      }

      const item = { name: "Arya" };
      const items = new Items(3);
      items[1] = item;

      for (const copy of [deepCloneFreeze(items), deepCloneFreeze({ items }).items]) {
        expect(copy).not.toBe(items);
        expect(Object.getPrototypeOf(copy)).toBe(Array.prototype);
        expect("count" in copy).toBe(false);
        expect(copy).toHaveLength(3);
        expect(0 in copy).toBe(false);
        expect(2 in copy).toBe(false);
        expect(copy[1]).not.toBe(item);
        expect(copy[1].name).toBe("Arya");
        expect(Object.isFrozen(copy)).toBe(true);
        expect(Object.isFrozen(copy[1])).toBe(true);
      }

      expect(items.count()).toBe(3);
      expect(items[1]).toBe(item);
      expect(Object.isFrozen(items)).toBe(false);
      expect(Object.isFrozen(item)).toBe(false);
    });

    it("should return primitive values unchanged", () => {
      const values = [void 0, null, false, "", 42, -0, NaN, 1n, Symbol("profile")];

      for (const value of values) {
        expect(Object.is(deepCloneFreeze(value), value), String(value)).toBe(true);
      }
    });

    it("should freeze an isolated copy of a graph with cycles and shared references", () => {
      const profile = { name: "Arya" };
      const input: { profile: typeof profile; items: unknown[] } = { profile, items: [profile] };
      input.items.push(input);

      const clone = deepCloneFreeze(input);

      expect(clone).not.toBe(input);
      expect(clone.items).not.toBe(input.items);
      expect(clone.profile).not.toBe(profile);
      expect(clone.items[0]).toBe(clone.profile);
      expect(clone.items[1]).toBe(clone);
      expect(Object.isFrozen(clone)).toBe(true);
      expect(Object.isFrozen(clone.items)).toBe(true);
      expect(Object.isFrozen(clone.profile)).toBe(true);

      expect(Object.isFrozen(input)).toBe(false);
      expect(Object.isFrozen(input.items)).toBe(false);
      expect(Object.isFrozen(profile)).toBe(false);
      expect(input.items[0]).toBe(profile);
      expect(input.items[1]).toBe(input);
      expect(profile.name).toBe("Arya");
      profile.name = "Sansa";
      input.items.push("new item");
      expect(clone.profile.name).toBe("Arya");
      expect(clone.items).toHaveLength(2);
    });

    it("should copy nested data properties of an already frozen input", () => {
      const key = Symbol("profile");
      const profile = { name: "Arya", items: new Array<string>(3) };
      profile.items[1] = "Needle";
      const input: { [key]: typeof profile } = Object.assign(Object.create(null), { [key]: profile });
      Object.defineProperty(input, "hiddenProfile", { value: profile });
      Object.defineProperty(input, Symbol.toStringTag, { value: "Profile" });
      Object.freeze(input);

      const clone = deepCloneFreeze(input);

      expect(clone).not.toBe(input);
      expect(Object.isFrozen(clone)).toBe(true);
      expect(Object.getPrototypeOf(clone)).toBe(null);
      expect(Reflect.get(clone, Symbol.toStringTag)).toBe("Profile");
      expect(clone[key]).not.toBe(profile);
      expect(clone[key].name).toBe("Arya");
      expect(Reflect.get(clone, "hiddenProfile")).toBe(clone[key]);
      expect(Object.isFrozen(clone[key])).toBe(true);
      expect(clone[key].items).not.toBe(profile.items);
      expect(clone[key].items).toHaveLength(3);
      expect(0 in clone[key].items).toBe(false);
      expect(clone[key].items[1]).toBe("Needle");
      expect(2 in clone[key].items).toBe(false);
      expect(Object.isFrozen(clone[key].items)).toBe(true);
      expect(Object.isFrozen(profile.items)).toBe(false);
      expect(Object.isFrozen(profile)).toBe(false);
    });
  });

  describe("isNodeJs", () => {
    it("should be false when the browser script loads without a process global", () => {
      const bundle = readFileSync(new URL("../dist/index.min.js", import.meta.url), "utf8");

      expect(runInNewContext(`${bundle}\n;globalThis.Toolroom.isNodeJs;`)).toBe(false);
    });

    it("should be true when the package loads with a Node version", () => {
      expect(isNodeJs).toBe(true);
    });
  });

  describe("validators", () => {
    describe("isPlainObject", () => {
      it("should reject arrays, class instances, and non-objects", () => {
        class Profile {
          name = "Arya";
        }

        const values = [
          { label: "array", value: [] },
          { label: "class instance", value: new Profile() },
          { label: "null", value: null },
          { label: "string", value: "Arya" },
          { label: "function", value: () => "Arya" },
        ];

        for (const { label, value } of values) {
          expect(isPlainObject(value), label).toBe(false);
        }
      });

      it("should accept ordinary objects with standard or null prototypes", () => {
        const local = { name: "Arya" };
        const dictionary: object = Object.assign(Object.create(null), local);

        expect(isPlainObject(local), "local").toBe(true);
        expect(isPlainObject(dictionary), "null prototype").toBe(true);
      });

      it("should check the outer shape without reading or requiring cloneable contents", () => {
        let reads = 0;
        const profile = {
          get name() {
            reads += 1;
            return "Arya";
          },
          displayName: () => "Arya",
        };

        expect(isPlainObject(profile)).toBe(true);
        expect(reads).toBe(0);
      });
    });

    it("should accept strings without coercing other values", () => {
      expect(isString(42)).toBe(false);
      expect(isString(null)).toBe(false);
      expect(isString("")).toBe(true);
      expect(isString("Arya")).toBe(true);
    });

    it("should accept only finite numbers", () => {
      expect(isFiniteNumber(NaN)).toBe(false);
      expect(isFiniteNumber(Infinity)).toBe(false);
      expect(isFiniteNumber("42")).toBe(false);
      expect(isFiniteNumber(0)).toBe(true);
    });

    it("should accept only values from the allowed list", () => {
      const allowed: readonly string[] = ["GET", "POST"];

      expect(ensureIn("DELETE", allowed)).toBe(false);
      expect(ensureIn("GET", allowed)).toBe(true);
    });

    describe("hasPattern", () => {
      it("should reject non-strings and strings that do not match", () => {
        expect(hasPattern(42, "[")).toBe(false);
        expect(hasPattern(" blue", "^blue$")).toBe(false);
      });

      it("should report an invalid pattern for a string", () => {
        expect(() => hasPattern("blue", "[")).toThrow(SyntaxError);
      });

      it("should accept a string that matches the pattern", () => {
        expect(hasPattern("blue", "^bl.*e$")).toBe(true);
      });
    });

    describe("hasProperty", () => {
      it("should reject non-objects even if a property is readable", () => {
        expect(hasProperty(null, "name")).toBe(false);
        expect(hasProperty("blue", "length")).toBe(false);
        expect(hasProperty(["blue"], "0")).toBe(false);
        expect(hasProperty(() => {}, "length")).toBe(false);
      });

      it("should reject missing properties and properties with an undefined value", () => {
        expect(hasProperty({}, "name")).toBe(false);
        expect(hasProperty({ name: void 0 }, "name")).toBe(false);
      });

      it("should accept readable own and inherited properties even with falsy values", () => {
        expect(hasProperty({ enabled: false }, "enabled")).toBe(true);
        expect(hasProperty(Object.create({ limit: 0 }), "limit")).toBe(true);
        expect(hasProperty({ value: null }, "value")).toBe(true);
      });
    });

    describe("isRecordOf", () => {
      it("should reject non-record values", () => {
        expect(isRecordOf(null, "boolean")).toBe(false);
        expect(isRecordOf([true], "boolean")).toBe(false);
        expect(isRecordOf(true, "boolean")).toBe(false);
        expect(isRecordOf(() => {}, "boolean")).toBe(false);
      });

      it("should reject any own or inherited enumerable value that fails the type check", () => {
        expect(isRecordOf({ active: true, archived: "false" }, "boolean")).toBe(false);
        expect(isRecordOf({ count: NaN }, "number")).toBe(false);
        expect(isRecordOf(Object.create({ archived: 0 }), "boolean")).toBe(false);
        expect(isRecordOf({ createdAt: "2026-01-01" }, Date)).toBe(false);
      });

      it("should propagate an invalid type descriptor just like is", () => {
        expect(() => isRecordOf({ active: true }, null)).toThrow(TypeError);
      });

      it("should accept a record whose enumerable values match a type name", () => {
        const value = Object.assign(Object.create({ archived: false }), { active: true });

        expect(isRecordOf<boolean>(value, "boolean")).toBe(true);
        expect(isRecordOf<string>({ name: "blue" }, "string")).toBe(true);
      });

      it("should accept a record whose values are instances of the requested constructor", () => {
        expect(isRecordOf<Date>({ createdAt: new Date("2026-01-01") }, Date)).toBe(true);
      });

      it("should accept an object with no enumerable string keys", () => {
        expect(isRecordOf<boolean>({}, "boolean")).toBe(true);
        expect(isRecordOf<boolean>({ [Symbol("ignored")]: "not a boolean" }, "boolean")).toBe(true);
      });
    });

    describe("isThenable", () => {
      it("should reject values without a callable then", () => {
        const invalidValues = [
          { label: "null", value: null },
          { label: "primitive", value: "value" },
          { label: "missing then", value: {} },
          { label: "non-callable then", value: { then: true } },
          { label: "plain function", value: () => {} },
        ];

        for (const { label, value } of invalidValues) {
          expect(isThenable(value), label).toBe(false);
        }
      });

      it("should propagate errors from reading then", () => {
        const value = {
          get then() {
            throw new RangeError();
          },
        };

        expect(() => isThenable(value)).toThrow(RangeError);
      });

      it("should accept native promises", () => {
        expect(isThenable(Promise.resolve(42))).toBe(true);
      });

      it("should detect callable then on objects and functions without invoking it", () => {
        let calls = 0;
        const then = () => {
          calls += 1;
        };

        expect(isThenable({ then })).toBe(true);
        expect(isThenable(Object.create({ then }))).toBe(true);
        expect(isThenable(Object.assign(() => {}, { then }))).toBe(true);
        expect(calls).toBe(0);
      });
    });
  });
});
