/**
 * The head of a table takes the columns of its rows: the classes of a row that set its
 * columns on a computer. A phone has no head.
 */
export const columnsOf = (line: string): string =>
	line
		.split(/\s+/)
		.filter((name) => /^(lg|xl):(grid-cols|gap-x)-/.test(name))
		.join(' ');
