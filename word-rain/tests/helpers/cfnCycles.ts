/**
 * Dependency cycles CloudFormation refuses ("Circular dependency between
 * resources") inside one template: Ref, Fn::GetAtt, Fn::Sub and DependsOn
 * edges, strongly connected components (Tarjan). A nested stack is one
 * resource of its parent, so a loop through it (the parent uses a nested
 * stack's output while the nested stack takes a parent resource as a
 * parameter) shows up here. `cdk synth` does not check this.
 */
type Template = { Resources?: Record<string, { Properties?: unknown; DependsOn?: string | string[] }> };

export function findCycles(t: Template): string[][] {
  const res = t.Resources ?? {};
  const names = new Set(Object.keys(res));
  const edges = new Map<string, Set<string>>([...names].map((n) => [n, new Set<string>()]));
  const walk = (v: unknown, from: string): void => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, from));
    const o = v as Record<string, unknown>;
    if (typeof o.Ref === 'string' && names.has(o.Ref)) edges.get(from)!.add(o.Ref);
    const att = o['Fn::GetAtt'];
    if (att) {
      const target = Array.isArray(att) ? String(att[0]) : String(att).split('.')[0]!;
      if (names.has(target)) edges.get(from)!.add(target);
    }
    if (typeof o['Fn::Sub'] === 'string') for (const m of o['Fn::Sub'].matchAll(/\$\{([^}.!]+)/g)) if (names.has(m[1]!)) edges.get(from)!.add(m[1]!);
    Object.values(o).forEach((x) => walk(x, from));
  };
  for (const [n, r] of Object.entries(res)) {
    walk(r.Properties, n);
    const d = r.DependsOn;
    (Array.isArray(d) ? d : d ? [d] : []).forEach((x) => names.has(x) && edges.get(n)!.add(x));
  }
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const on = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  const strong = (v: string) => {
    idx.set(v, index);
    low.set(v, index);
    index += 1;
    stack.push(v);
    on.add(v);
    for (const w of edges.get(v)!) {
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) {
      const c: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        on.delete(w);
        c.push(w);
      } while (w !== v);
      if (c.length > 1 || edges.get(v)!.has(v)) out.push(c);
    }
  };
  for (const n of names) if (!idx.has(n)) strong(n);
  return out;
}
