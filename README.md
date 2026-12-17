# ToolRoom

**With ToolRoom, your original data stay intact while you try out changes in a draft.** This JavaScript package brings together deep cloning and freezing, nested property access, change detection, and value validation, with no runtime dependencies.

## Quick start: edit a frozen snapshot

Install ToolRoom from npm:

```sh
npm install toolroom
```

```js
import { deepCloneUnfreeze, deepFreeze, get, isEmpty, isString, set } from "toolroom";

const original = deepFreeze({ profile: { name: "Arya" } });
const draft = deepCloneUnfreeze(original);
const proposedName = "Sansa"; // Input from a profile editor.

if (!isString(proposedName) || isEmpty(proposedName)) {
  throw new Error("Enter a non-blank profile name.");
}

set(draft, "profile.name", proposedName);

console.log(get(draft, "profile.name")); // Sansa
console.log(get(original, "profile.name")); // Arya
```

## Upgrading from 1.0.2 to 1.0.3

- `set` now throws `TypeError` before modifying the target if a path contains a reserved segment. In 1.0.2 it skipped those writes silently. Update callers that relied on the silent no-op to reject those paths before calling `set` or handle the exception.
- TypeScript consumers of the ESM entry need `module: "ESNext"` with `moduleResolution: "Bundler"`. The ESM declarations use extensionless re-exports, which TypeScript's `NodeNext` resolver does not resolve in ESM. Node.js still runs the compiled ESM bundle, and the CommonJS declarations still work with `NodeNext`.

## Recognize promise-like results

When a hook can return either a plain value or a promise-like object, pass its return value to `isThenable`. It recognizes a callable `then`, including one inherited by an object or function, without invoking it.

```js
import { isThenable } from "toolroom";

function save() {
  return Promise.resolve("saved");
}

async function saveAsync() {
  return "saved";
}

const pending = save();
const adapterResult = { then: pending.then.bind(pending) };

console.log(isThenable(pending)); // true
console.log(isThenable(saveAsync())); // true
console.log(isThenable(adapterResult)); // true
console.log(isThenable("saved")); // false
```

## Choose your entry point

### Node.js: ESM or CommonJS

The package manifest in this repository declares Node.js `>=22.0.0`. For a published version, check its own manifest. The support policy covers only branches in Active LTS or Maintenance LTS, starting with the oldest branch still in LTS that meets the declared minimum. Check the [official Node.js release schedule](https://nodejs.org/en/about/previous-releases#release-schedule) when choosing a version.

Use the `toolroom` entry point for compiled JavaScript. The package provides TypeScript declarations for both module formats. Choose ESM or CommonJS for your application. The quick start uses ESM. In CommonJS, use `require`:

```js
const { isString } = require("toolroom");
console.log(isString("Arya")); // true
```

### Browser script

The UMD bundle supports CommonJS and AMD. In a page with neither loader, a classic script exposes `Toolroom` without requiring other scripts. Serve `dist/index.min.js` alongside your page as shown below, or use the package path `toolroom@1.0.3/dist/index.min.js` on UNPKG:

```html
<script src="./dist/index.min.js"></script>
<script>
  console.log(Toolroom.get({ profile: { name: "Arya" } }, "profile.name"));
</script>
```

### TypeScript source

With Bun or a tool that transpiles TypeScript dependencies, import `toolroom/source` to use the unbundled TypeScript. For ordinary Node.js use `toolroom`, which loads compiled JavaScript.

```ts
import { isFiniteNumber } from "toolroom/source";

console.log(isFiniteNumber(42)); // true
```

## API

Import these functions from `toolroom`. Use the path helpers to work with nested fields, the copy helpers to keep an original separate from a draft, and the validators to check values before using them.

### Read, write, and select properties

| Function | Behavior |
| --- | --- |
| `get(object, path, defaultValue?)` | Reads a dot-separated path, including existing array indices. If a lookup returns `undefined`, returns `defaultValue ?? null`. A non-object target or a path that is not a non-empty string returns `defaultValue` directly. |
| `set(object, path, value)` | Assigns the value in place, overwriting an existing leaf. It creates containers for missing or falsy intermediate segments. If any segment is `__proto__`, `constructor`, or `prototype`, it throws `TypeError` before modifying the target. Use trusted objects and paths appropriate for your application. |
| `getOrCreate(object, path, defaultValue)` | Returns the existing own data value at a dot-separated path, even if it is `undefined`. If the path is missing, it creates the missing branch, stores the default value, and returns it. |
| `getOrCreate(map, key, defaultValue)` | Uses a literal key in a `Map` or `WeakMap` created in the current JavaScript context. It inserts the default only if the key is absent. Weak keys must be objects or functions. |
| `pick(source, keys)` | Returns a new object containing the selected own properties. It skips missing and inherited properties. |

When `set` or `getOrCreate` creates an intermediate container, it uses an array if the next segment is a canonical array index (`0` through `4294967294`). Existing objects and arrays keep their type. Skipped indices remain holes, and segments such as `01` and `-1` are text keys.

`getOrCreate` treats inherited properties as absent. It throws `TypeError` for reserved segments, accessors, or existing intermediate values it cannot traverse. A function default is stored and returned as-is, without calling it. The result of an arbitrary object path is `unknown` in TypeScript because an existing value can have a different type from the default.

```js
import { getOrCreate } from "toolroom";

const config = {};
getOrCreate(config, "items.0.name", "Arya");
console.log(config.items[0].name); // Arya

const theme = () => "dark";
console.log(getOrCreate(config, "ui.theme", theme) === theme); // true
```

### Compare, freeze, and copy values

| Function | Behavior |
| --- | --- |
| `hasChanged(previous, current)` | Compares arrays by index and recursively compares values at an object's own enumerable string keys. It uses `Object.is` for non-object values and does not compare prototypes or collection contents such as `Map` entries. |
| `deepFreeze(value, freezeClassInstances?)` | Freezes the input and traversed properties in place and returns the original value. It skips objects that are already frozen, including their properties. Set `freezeClassInstances` to also walk non-plain prototypes. Freezing a `Map` or `Set` does not freeze its contents. |
| `deepCloneUnfreeze<T>(value, cloneClassInstances?)` | Makes a writable copy of plain objects and arrays, preserving shared references and cycles in supported structures. It also clones `Date`, `RegExp`, `Map`, and `Set`. Other class instances remain shared by default. Set `cloneClassInstances` to copy them with their prototype and property descriptors, without calling their constructors. Promises and weak collections remain shared. |
| `deepCloneFreeze<T>(value)` | Returns an independent, deeply frozen copy and leaves the original untouched. Primitives are returned unchanged. The result is deeply readonly in TypeScript. |

Use `deepCloneFreeze` for snapshots of data. It copies own data properties, including symbols and non-enumerable properties, and preserves sparse arrays, cycles, and shared references within the copy. It accepts arrays and plain objects from the current JavaScript context and preserves null prototypes on plain objects. Accessors and unsupported values such as functions, promises, `Map`, `Set`, `Date`, and non-array class instances cause a `TypeError` at any depth. The helper does not invoke getters on ordinary data objects or return a partial copy. Pass ordinary data values, not proxies or objects with altered built-in prototypes.

An `Array` subclass instance becomes an ordinary array in the copy. The copy keeps the instance's own data properties but drops its subclass prototype and inherited methods. The TypeScript return type follows the input type and can still include subclass members. Pass the instance as an array type if you want the result type to omit those members.

Use composition when a collection needs update methods. Store an ordinary array in an object that provides those methods, and pass only the array to `deepCloneFreeze`. Keep application behavior on the containing object and avoid subclassing native types such as `Array` to add it.

```js
import { deepCloneFreeze } from "toolroom";

const profile = { name: "Arya" };
const snapshot = deepCloneFreeze({ profile });
profile.name = "Sansa";
console.log(snapshot.profile.name); // Arya
```

### Detect a Node-compatible runtime

`isNodeJs: boolean` is computed when the module loads. It is `true` when `process.versions.node` is truthy, including in Node.js and compatible runtimes that expose it, and `false` when `process` or the Node version is absent. It is not recomputed after load and does not guarantee that a particular Node API exists.

### Check types and object shape

| Function | Behavior |
| --- | --- |
| `isEmpty(value)` | Returns `true` for `null`, `undefined`, a string that is empty after trimming, an array of length zero, or an object with no own enumerable string keys. |
| `is<T>(value, type)` | Checks a type name without coercion or uses `instanceof` for a constructor. The names `"array"`, `"object"`, and `"number"` have specific checks: arrays, non-null non-array objects, and numbers other than `NaN`, respectively. A successful check narrows to `T` in TypeScript. |
| `isFunction(value)` | Checks whether `typeof value` is `"function"`. |
| `isString(value)` | Checks for a string primitive without converting other values to strings. |
| `isNumber(value)` | Checks for a number other than `NaN`. It accepts positive and negative infinity. |
| `isFiniteNumber(value)` | Checks for a finite number. It rejects `NaN`, infinities, and numeric strings. |
| `isBoolean(value)` | Checks for the primitive values `true` and `false` without coercion. |
| `isObject(value)` | Checks for a non-null object, excluding arrays and functions. It accepts class instances. |
| `isPlainObject(value)` | Checks for an ordinary object with the current context's `Object.prototype` or a null prototype. It excludes arrays and class instances. It checks the object's shape, without requiring that `deepCloneFreeze` can copy its contents. |
| `isThenable(value)` | Narrows `unknown` to `PromiseLike<unknown>` in TypeScript when a non-null object or function has a callable `then`. It reads `then` without invoking it. If the lookup throws, the error propagates. |
| `hasProperty(value, property)` | Checks whether a non-null, non-array object has an own or inherited property whose value is not `undefined`. Values such as `false`, `0`, and `null` count as present. Functions are excluded. |
| `isRecordOf<T>(value, type)` | Checks each enumerable string-keyed value of a non-null, non-array object using `is<T>`, with a type name such as `"boolean"` or a constructor such as `Date`. It includes inherited enumerable keys, skips symbols, and accepts objects with no enumerable string keys. A successful check narrows to `Record<string, T>` in TypeScript. |

### Check lengths, patterns, ranges, and membership

| Function | Behavior |
| --- | --- |
| `hasLength(value, length)` | Checks whether a string or array has exactly `length` elements or code units, using its `.length` property. |
| `hasMinLength(value, length)` | Checks whether a string or array has a `.length` of at least `length`. |
| `hasMaxLength(value, length)` | Checks whether a string or array has a `.length` of at most `length`. |
| `hasLengthBetween(value, min, max)` | Checks whether a string or array has a `.length` between `min` and `max`, inclusive. |
| `hasPattern(value, pattern)` | Tests a string against a regular expression built from the `pattern` string. It returns `false` for non-strings or non-matches. An invalid pattern throws `SyntaxError` when `value` is a string. |
| `isLessThan(value, limit)` | Checks whether a number other than `NaN` is strictly below `limit`. |
| `isGreaterThan(value, limit)` | Checks whether a number other than `NaN` is strictly above `limit`. |
| `isBetween(value, min, max)` | Checks whether a number other than `NaN` lies between `min` and `max`, inclusive. |
| `ensureIn(value, allowed)` | Checks whether the allowed array includes `value`, using `Array.prototype.includes` without coercion. |

## Develop

Write code that people and AI assistants can read and understand. Keep the main flow visible and pass shared state explicitly to helpers so readers can see what each helper depends on and changes. Extract helpers when that makes the code easier to follow.

Do not use underscores (`_`) as digit separators in numeric literals. For example, write `4294967295` instead of `4_294_967_295`.

Omit file extensions in relative imports and re-exports between TypeScript source modules. Keep extensions in paths that identify compiled files.

1. Fork the [source repository on GitHub](https://github.com/Masquerade-Circus/toolroom) and clone your fork.
2. Add or edit the code, tests, or docs for your change.
3. From the repository root, install dependencies, build, and run the tests:

   ```sh
   npm ci
   bun run build
   bun run test
   ```

4. Open a pull request against ToolRoom. Explain what changed and how you checked it.

## License and origin

ToolRoom is licensed under Apache-2.0. See [LICENSE](LICENSE).

This code was extracted from the Utils module (`valyrian.js/utils`) from [Valyrian.js](https://github.com/Masquerade-Circus/valyrian.js) so other frameworks and tools can reuse its helpers for nested property access, deep cloning and freezing, change detection, and value validation without the framework.

The `isNodeJs` check comes from the Valyrian.js runtime core.
