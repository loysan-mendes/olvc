const PAGE_SIZE = 500;

type CountedPage<Row> = { data: Row[] | null; count: number | null; error: unknown };

export async function readAllRows<Row extends { id: string }>(
  readPage: (from: number, to: number) => PromiseLike<CountedPage<Row>>,
): Promise<Row[]> {
  const rows: Row[] = [];
  const ids = new Set<string>();
  let expectedCount: number | null = null;

  do {
    const { data, count, error } = await readPage(rows.length, rows.length + PAGE_SIZE - 1);
    if (error || data === null || count === null) throw new Error("Could not load a page of records.");
    if ((expectedCount !== null && count !== expectedCount) || (!data.length && rows.length < count)) {
      throw new Error("The records changed while the report was loading.");
    }
    expectedCount = count;
    for (const row of data) {
      if (ids.has(row.id)) throw new Error("The report contains overlapping pages.");
      ids.add(row.id);
      rows.push(row);
    }
  } while (rows.length < expectedCount);

  if (rows.length !== expectedCount) throw new Error("The report row count could not be verified.");
  return rows;
}
