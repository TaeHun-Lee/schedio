type SnapshotState = {
  copies: WeakMap<object, unknown>;
};

// Shared language intrinsics are external identity leaves, just like executable
// functions. They must never become part of this helper's freeze traversal.
const SHARED_INTRINSIC_OBJECTS = new WeakSet<object>([
  Object.prototype,
  Function.prototype,
  Array.prototype,
  Date.prototype,
  Map.prototype,
  Set.prototype,
  Promise.prototype,
  Error.prototype,
  RegExp.prototype,
  JSON,
  Reflect,
  Math,
]);

function invalid(label: string, message: string): never {
  throw new TypeError(`${label} ${message}`);
}

function snapshotValue<T>(value: T, label: string, state: SnapshotState): T {
  if (value === null || value === undefined || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return invalid(label, "contains a non-finite number.");
    return value;
  }
  if (typeof value === "function") {
    // Executable units are opaque identity leaves. Source authority and the
    // registry-owned exact-object binding validate them; this constructor must
    // never mutate a function or any caller-owned function prototype.
    return value;
  }
  if (typeof value !== "object") return invalid(label, "contains an unsupported value.");
  if (SHARED_INTRINSIC_OBJECTS.has(value)) return value;

  const existing = state.copies.get(value);
  if (existing !== undefined) return existing as T;

  let prototype: object | null;
  let descriptors: PropertyDescriptorMap;
  try {
    prototype = Object.getPrototypeOf(value);
    descriptors = Object.getOwnPropertyDescriptors(value);
  } catch {
    return invalid(label, "descriptors are unavailable.");
  }

  if (Array.isArray(value)) {
    if (prototype !== Array.prototype) return invalid(label, "must use a plain array.");
    const lengthDescriptor = descriptors.length;
    const length = lengthDescriptor && "value" in lengthDescriptor ? lengthDescriptor.value : undefined;
    if (!Number.isSafeInteger(length) || length < 0) return invalid(label, "has an invalid array length.");
    const propertyKeys = Reflect.ownKeys(descriptors).filter((key) => key !== "length");
    const isDenseDataArray = propertyKeys.every((key) => (
      typeof key === "string"
      && /^(0|[1-9]\d*)$/.test(key)
      && Number(key) < length
      && Boolean(descriptors[key]?.enumerable)
      && Boolean(descriptors[key] && "value" in descriptors[key])
    )) && propertyKeys.length === length;
    if (!isDenseDataArray) return invalid(label, "contains an unsupported array property.");
    const result: unknown[] = [];
    state.copies.set(value, result);
    for (let index = 0; index < length; index += 1) {
      const descriptor = descriptors[String(index)];
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
        return invalid(`${label}[${index}]`, "must be an enumerable data property.");
      }
      result.push(snapshotValue(descriptor.value, `${label}[${index}]`, state));
    }
    return Object.freeze(result) as T;
  }

  const ownKeys = Reflect.ownKeys(descriptors);
  const hasOnlyEnumerableDataProperties = ownKeys.every((key) => (
    typeof key === "string"
    && Boolean(descriptors[key]?.enumerable)
    && Boolean(descriptors[key] && "value" in descriptors[key])
  ));
  if (!hasOnlyEnumerableDataProperties) return invalid(label, "contains a non-data property.");
  if (prototype !== Object.prototype && prototype !== null) return invalid(label, "must use a plain object.");
  const result = Object.create(prototype) as Record<string, unknown>;
  state.copies.set(value, result);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string") return invalid(label, "cannot contain symbol properties.");
    const descriptor = descriptors[key];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      return invalid(`${label}.${key}`, "must be an enumerable data property.");
    }
    Object.defineProperty(result, key, {
      value: snapshotValue(descriptor.value, `${label}.${key}`, state),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return Object.freeze(result) as T;
}

/**
 * Seals a code-owned built-in definition before it crosses a module boundary.
 * This is only an immutable snapshot constructor; it grants no registry trust.
 */
export function defineImmutableBuiltIn<T extends object>(definition: T, label: string): T {
  return snapshotValue(definition, label, { copies: new WeakMap<object, unknown>() });
}
