import React from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Figure } from '../Figure';
import { Funnel } from '../../Funnel';

const moneyCalls = ['formatCurrency', 'formatExactMoney', 'formatTableMoney', 'formatTileMoney', 'money'];

/** Inspect the money expression's own element, not unrelated headings in the same file. */
function oversizedMoney(source: string): string[] {
  // A matching expression's exact source text must occur in the file. Skip only the AST work.
  if (!moneyCalls.some((name) => source.includes(name))) return [];
  const file = ts.createSourceFile('screen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && moneyCalls.includes(node.expression.getText(file))) {
      let parent: ts.Node | undefined = node.parent;
      while (parent && !ts.isJsxElement(parent) && !ts.isJsxSelfClosingElement(parent)) parent = parent.parent;
      if (parent && ts.isJsxElement(parent)) {
        const opening = parent.openingElement;
        const cls = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(file) === 'className');
        if (cls && /\btext-(?:base|lg|xl|[2-9]xl|metric|page|group|section|\[\d+(?:\.\d+)?(?:px|rem|em)\])/.test(cls.getText(file))) {
          found.push(opening.getText(file).replace(/\s+/g, ' '));
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Table formatters, and the page wrappers that call them. A card figure must not take its `value` or `caption` from these. */
const cardTags = ['MoneyStep'];
const tableFormatters = ['formatCurrency', 'formatTableMoney', 'formatExactMoney', 'tableMoney', 'fmt'];

/**
 * #3849: a money figure on a card (a tile) shows the short form from the tile formatter. The exact amount belongs to its tooltip and its
 * name. A card's `value` or `caption` (a JSX attribute or an object property) that calls a table formatter shows the exact amount and bleeds.
 */
function tableMoneyOnCard(source: string): string[] {
  if (!tableFormatters.some((name) => source.includes(name))) return [];
  const file = ts.createSourceFile('card.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const calls = (node: ts.Node): boolean => {
    let hit = false;
    const look = (child: ts.Node) => {
      if (ts.isCallExpression(child) && tableFormatters.includes(child.expression.getText(file))) hit = true;
      ts.forEachChild(child, look);
    };
    look(node);
    return hit;
  };
  const visit = (node: ts.Node) => {
    // A JSX attribute counts on a card part only; a detail figure beside it (a drawer line) is a table-size field and keeps the exact amount.
    const onCard = ts.isJsxAttribute(node) && ts.isJsxOpeningLikeElement(node.parent.parent) && cardTags.includes(node.parent.parent.tagName.getText(file));
    const named = onCard ? (node as ts.JsxAttribute).name.getText(file) : ts.isPropertyAssignment(node) ? node.name.getText(file) : '';
    const initializer = onCard ? (node as ts.JsxAttribute).initializer : ts.isPropertyAssignment(node) ? node.initializer : undefined;
    if (['value', 'caption'].includes(named) && initializer && calls(initializer)) found.push(node.getText(file).replace(/\s+/g, ' ').slice(0, 120));
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('figure scale', () => {
  it('flags a card figure that takes its value from a table formatter (planted violations)', () => {
    expect(tableMoneyOnCard('<MoneyStep value={tableMoney(contractValue)} />')).toHaveLength(1);
    expect(tableMoneyOnCard('const items = [{ key: "a", value: formatCurrency(amount / 100, currency) }];')).toHaveLength(1);
    expect(tableMoneyOnCard('<MoneyStep caption={t("x", { amount: formatTableMoney(v, c) })} />')).toHaveLength(1);
    expect(tableMoneyOnCard('const items = [{ value: fmt(target.amount, target.currency) }];')).toHaveLength(1);
  });
  it('accepts a card figure made by the shared short-and-exact helper', () => {
    expect(tableMoneyOnCard('<MoneyStep {...cardMoney(contractValue)} />')).toHaveLength(0);
    expect(tableMoneyOnCard('<ExactAmount value={short} exact={exact} />')).toHaveLength(0);
    expect(tableMoneyOnCard('const items = [{ ...card(target.amount, target.currency), valueTestId: "x" }];')).toHaveLength(0);
  });
  it('keeps every money figure on the contract, age and billing plan cards off the table formatters', () => {
    const root = process.cwd();
    const cardParts = ['src/components/finance/AgeingStrip.tsx', 'pages/project-detail/ContractCascade.tsx', 'pages/project-detail/MoneyStep.tsx', 'pages/BillingPlan.tsx'];
    const violations = cardParts.flatMap((name) => tableMoneyOnCard(readFileSync(join(root, name), 'utf8')).map((hit) => `${name}|${hit}`));
    expect(violations).toEqual([]);
  });

  it('keeps funnel money at table size without merging currency lines', () => {
    const { container } = render(<Funnel stages={[{ name: 'Tender', value: <><div>$1M</div><div>IDR 2M</div></> }]} />);
    const amount = container.querySelector('[data-funnel-stage-amount]');
    expect(amount).toHaveClass('text-control', 'font-normal');
    expect(amount?.querySelectorAll(':scope > div')).toHaveLength(2);
  });
  it('finds a money expression with its own oversized font class', () => {
    expect(oversizedMoney('<span className="text-lg">{formatCurrency(value, currency)}</span>')).toHaveLength(1);
    expect(oversizedMoney('<span className="text-[20px]">{formatCurrency(value, currency)}</span>')).toHaveLength(1);
    expect(oversizedMoney('<span className="md:text-[1.25rem]">{formatCurrency(value, currency)}</span>')).toHaveLength(1);
    expect(oversizedMoney('<span className="text-control">{formatCurrency(value, currency)}</span>')).toHaveLength(0);
  });
  it('uses the table tier by default for money in rows and panels', () => {
    render(<main><div data-testid="panel"><Figure>$200,000</Figure></div></main>);
    const amount = screen.getByText('$200,000');
    expect(amount).toHaveAttribute('data-figure-tier', 'table');
    expect(amount).toHaveClass('text-control', 'font-normal');
    for (const oversized of ['text-page', 'text-metric', 'text-group']) expect(amount).not.toHaveClass(oversized);
  });

  it('uses only the shared tile and header tiers for prominent figures', () => {
    render(<><Figure tier="tile">$2M</Figure><Figure tier="header">$1M</Figure></>);
    expect(screen.getByText('$2M')).toHaveClass('text-page', 'font-semibold');
    expect(screen.getByText('$1M')).toHaveClass('text-group', 'font-semibold');
  });

  it('does not let a row override the figure scale with utility classes', () => {
    render(<Figure className="text-metric font-bold md:text-[length:18px] text-destructive-text">$200,000</Figure>);
    const amount = screen.getByText('$200,000');
    expect(amount).toHaveClass('text-control', 'font-normal', 'text-destructive-text');
    expect(amount).not.toHaveClass('text-metric');
    expect(amount).not.toHaveClass('font-bold');
    expect(amount).not.toHaveClass('md:text-[length:18px]');
  });

  it('keeps the larger emitted figure classes inside tile and header parts', () => {
    const root = process.cwd();
    const allowedTiles = new Set([
      'src/components/blocks/figures/KPITile.tsx',
      'src/components/blocks/figures/StatTiles.tsx',
      'src/components/blocks/FigureCard.tsx',
    ]);
    const violations: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith('.tsx') && !/\.(?:test|spec)\.tsx$/.test(entry.name)) {
          const name = relative(root, path);
          const source = readFileSync(path, 'utf8');
          for (const opening of oversizedMoney(source)) {
            violations.push(`${name}|${opening}`);
          }
          if (/<Figure\b[^>]*\btier=["']tile["']/.test(source) && !allowedTiles.has(name)) violations.push(name);
          if (/<Figure\b[^>]*\btier=["']header["']/.test(source) && !/Header\.tsx$/.test(name)) violations.push(name);
        }
      }
    };
    for (const dir of ['pages', 'components', 'src']) walk(join(root, dir));
    expect(violations).toEqual([]);
  });
});
