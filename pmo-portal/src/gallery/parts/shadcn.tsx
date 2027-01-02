import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/src/components/shadcn/avatar';
import { Badge } from '@/src/components/shadcn/badge';
import { Button } from '@/src/components/shadcn/button';
import { ButtonGroup, ButtonGroupText } from '@/src/components/shadcn/button-group';
import { Calendar } from '@/src/components/shadcn/calendar';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/src/components/shadcn/card';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/src/components/shadcn/chart';
import { Checkbox } from '@/src/components/shadcn/checkbox';
import { ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/src/components/shadcn/context-menu';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/src/components/shadcn/dialog';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import { IconPlaceholder } from '@/src/components/shadcn/icon-placeholder';
import { Input } from '@/src/components/shadcn/input';
import { Menu } from '@/src/components/shadcn/menu';
import { NativeSelect, NativeSelectOption } from '@/src/components/shadcn/native-select';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/src/components/shadcn/popover';
import { Progress, ProgressLabel, ProgressValue } from '@/src/components/shadcn/progress';
import { ScrollArea } from '@/src/components/shadcn/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/shadcn/select';
import { Separator } from '@/src/components/shadcn/separator';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { Spinner } from '@/src/components/shadcn/spinner';
import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/src/components/shadcn/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/shadcn/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/src/components/shadcn/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/src/components/shadcn/tooltip';
import { formatCompactCurrency } from '@/src/lib/format';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import type { GalleryPart, Sample } from '../galleryTypes';
import { Hold, Narrow, Row, Stack } from '../helpers';

const options = (s: Sample) => [{ value: 'a', label: s.w.itemA }, { value: 'b', label: s.w.itemB }, { value: 'c', label: s.long }];
const select = (s: Sample, start: string, disabled = false) => (
  <Select items={options(s)} defaultValue={start} disabled={disabled}>
    <SelectTrigger aria-label={s.w.item} className="w-full"><SelectValue /></SelectTrigger>
    <SelectContent>{options(s).map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
  </Select>
);

export const shadcnParts: GalleryPart[] = [
  { id: 'shadcn/avatar', textless: true, states: [
    { state: 'sizes', draw: () => <Row>{(['sm', 'default', 'lg'] as const).map((size) => <Avatar key={size} size={size}><AvatarFallback>RK</AvatarFallback></Avatar>)}</Row> },
    { state: 'badge', draw: () => <Avatar><AvatarFallback>RK</AvatarFallback><AvatarBadge /></Avatar> },
    { state: 'group', draw: () => <AvatarGroup><Avatar><AvatarFallback>RK</AvatarFallback></Avatar><Avatar><AvatarFallback>BS</AvatarFallback></Avatar><AvatarGroupCount>+3</AvatarGroupCount></AvatarGroup> },
  ] },
  { id: 'shadcn/badge', states: [
    { state: 'variants', draw: (s) => <Row>{(['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const).map((variant) => <Badge key={variant} variant={variant}>{s.w.waiting}</Badge>)}</Row> },
    { state: 'long', draw: (s) => <Narrow><Badge>{s.long}</Badge><Badge variant="outline">{s.money}</Badge></Narrow> },
  ] },
  { id: 'shadcn/button', states: [
    { state: 'variants', draw: (s) => <Row>{(['default', 'outline', 'secondary', 'ghost', 'destructive', 'link'] as const).map((variant) => <Button key={variant} variant={variant}>{s.w.save}</Button>)}</Row> },
    { state: 'sizes', draw: (s) => <Row>{(['sm', 'default', 'lg'] as const).map((size) => <Button key={size} size={size}>{s.w.save}</Button>)}<Button size="icon" aria-label={s.w.add}><IconPlaceholder lucide="PlusIcon" /></Button></Row> },
    { state: 'disabled', draw: (s) => <Button disabled>{s.w.save}</Button> },
    { state: 'long', draw: (s) => <Narrow><Button>{s.long}</Button></Narrow> },
  ] },
  { id: 'shadcn/button-group', states: [
    { state: 'basic', draw: (s) => <ButtonGroup aria-label={s.w.view}><ButtonGroupText>{s.w.view}</ButtonGroupText><Button variant="outline">{s.w.list}</Button><Button variant="outline">{s.w.board}</Button></ButtonGroup> },
    { state: 'long', draw: (s) => <Narrow><ButtonGroup><ButtonGroupText>{s.money}</ButtonGroupText><Button variant="outline">{s.long}</Button></ButtonGroup></Narrow> },
  ] },
  { id: 'shadcn/calendar', textless: true, states: [
    { state: 'selected', draw: () => <Hold<Date | undefined> start={new Date(2026, 5, 17)}>{(day, set) => <Calendar mode="single" selected={day} onSelect={set} defaultMonth={new Date(2026, 5, 1)} locale={getDateFnsLocale()} weekStartsOn={1} />}</Hold> },
    { state: 'disabled', draw: () => <Calendar mode="single" disabled={{ after: new Date(2026, 5, 10) }} defaultMonth={new Date(2026, 5, 1)} locale={getDateFnsLocale()} weekStartsOn={1} /> },
  ] },
  { id: 'shadcn/card', states: [
    { state: 'basic', draw: (s) => <Card><CardHeader><CardTitle>{s.w.item}</CardTitle><CardDescription>{s.w.helpText}</CardDescription><CardAction><Button size="sm" variant="outline">{s.w.edit}</Button></CardAction></CardHeader><CardContent>{s.w.itemA}</CardContent><CardFooter>{s.w.total}</CardFooter></Card> },
    { state: 'small', draw: (s) => <Card size="sm"><CardHeader><CardTitle>{s.w.item}</CardTitle></CardHeader><CardContent>{s.w.itemA}</CardContent></Card> },
    { state: 'long', draw: (s) => <Narrow><Card><CardHeader><CardTitle>{s.long}</CardTitle></CardHeader><CardContent>{s.money}</CardContent></Card></Narrow> },
  ] },
  { id: 'shadcn/chart', states: [
    { state: 'long', draw: (s) => (
      <figure className="min-w-0">
        <ChartContainer config={{ plan: { label: s.w.plan, color: 'hsl(var(--muted-foreground))' }, actual: { label: s.w.actual, color: 'hsl(var(--primary))' } }} initialDimension={{ width: 640, height: 240 }} className="h-[240px] w-full aspect-auto">
          <BarChart data={[{ name: s.w.itemA, plan: s.amount, actual: s.amount * 0.8 }, { name: s.w.itemB, plan: s.amount * 0.6, actual: s.amount * 0.7 }]}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="name" tickLine={false} axisLine={false} />
            <YAxis width={96} tickLine={false} axisLine={false} tickFormatter={(value: number) => formatCompactCurrency(value, 'IDR')} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="plan" fill="var(--color-plan)" isAnimationActive={false} />
            <Bar dataKey="actual" fill="var(--color-actual)" isAnimationActive={false} />
          </BarChart>
        </ChartContainer>
        <figcaption className="text-control text-muted-foreground">{s.w.plan}: {s.money}</figcaption>
      </figure>
    ) },
  ] },
  { id: 'shadcn/checkbox', textless: true, states: [
    { state: 'basic', draw: (s) => <Row><Checkbox aria-label={s.w.select} /><Checkbox aria-label={s.w.select} defaultChecked /></Row> },
    { state: 'disabled', draw: (s) => <Row><Checkbox aria-label={s.w.select} disabled /><Checkbox aria-label={s.w.select} disabled defaultChecked /></Row> },
    { state: 'error', draw: (s) => <Checkbox aria-label={s.w.select} aria-invalid /> },
  ] },
  { id: 'shadcn/context-menu', states: [
    { state: 'opens', draw: (s) => (
      <ContextMenu>
        <ContextMenuTrigger className="block rounded-md border border-border p-3">{s.w.rightClick} {s.long}</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>{s.w.edit}</ContextMenuItem>
          <ContextMenuItem disabled>{s.w.send}</ContextMenuItem>
          <ContextMenuCheckboxItem checked>{s.long}</ContextMenuCheckboxItem>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive">{s.w.remove}</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    ) },
  ] },
  { id: 'shadcn/dialog', states: [
    { state: 'opens', draw: (s) => (
      <Dialog>
        <DialogTrigger render={<Button variant="outline" data-gallery-opens />}>{s.w.open}</DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>{s.w.item}</DialogTitle><DialogDescription>{s.long}</DialogDescription></DialogHeader>
          <p>{s.money}</p>
          <DialogFooter><DialogClose render={<Button variant="outline" />}>{s.w.close}</DialogClose></DialogFooter>
        </DialogContent>
      </Dialog>
    ) },
  ] },
  { id: 'shadcn/dropdown-menu', states: [
    { state: 'opens', draw: (s) => (
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" data-gallery-opens />}>{s.w.open}</DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-40">
          <DropdownMenuGroup><DropdownMenuLabel>{s.w.item}</DropdownMenuLabel><DropdownMenuItem>{s.w.edit}</DropdownMenuItem><DropdownMenuItem disabled>{s.w.send}</DropdownMenuItem></DropdownMenuGroup>
          <DropdownMenuCheckboxItem checked>{s.long}</DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive">{s.w.remove}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ) },
  ] },
  { id: 'shadcn/icon-placeholder', textless: true, states: [
    { state: 'variants', draw: () => <Row>{['PlusIcon', 'CheckIcon', 'ListFilterIcon', 'Trash2Icon', 'XIcon'].map((name) => <IconPlaceholder key={name} lucide={name} className="size-4" />)}</Row> },
  ] },
  { id: 'shadcn/input', states: [
    { state: 'basic', draw: (s) => <Stack><Input aria-label={s.w.name} placeholder={s.w.name} /><Input aria-label={s.w.name} defaultValue={s.w.itemA} /></Stack> },
    { state: 'disabled', draw: (s) => <Input aria-label={s.w.name} disabled defaultValue={s.w.itemA} /> },
    { state: 'error', draw: (s) => <Input aria-label={s.w.name} aria-invalid defaultValue={s.w.itemA} /> },
    { state: 'long', draw: (s) => <Input aria-label={s.w.name} defaultValue={s.long} /> },
  ] },
  { id: 'shadcn/menu', states: [
    { state: 'opens', draw: (s) => (
      <Menu.Root>
        <Menu.Trigger render={<Button variant="outline" data-gallery-opens />}>{s.w.open}</Menu.Trigger>
        <Menu.Portal><Menu.Positioner sideOffset={4} className="z-50"><Menu.Popup className="rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
          <Menu.Item className="px-3 py-2 text-control">{s.w.edit}</Menu.Item>
          <Menu.Item className="px-3 py-2 text-control">{s.long}</Menu.Item>
        </Menu.Popup></Menu.Positioner></Menu.Portal>
      </Menu.Root>
    ) },
  ] },
  { id: 'shadcn/native-select', states: [
    { state: 'sizes', draw: (s) => <Row>{(['sm', 'default'] as const).map((size) => <NativeSelect key={size} size={size} aria-label={s.w.item}>{options(s).map((option) => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}</NativeSelect>)}</Row> },
    { state: 'disabled', draw: (s) => <NativeSelect disabled aria-label={s.w.item}><NativeSelectOption>{s.w.itemA}</NativeSelectOption></NativeSelect> },
    { state: 'long', draw: (s) => <Narrow><NativeSelect aria-label={s.w.item} defaultValue="c" className="w-full">{options(s).map((option) => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}</NativeSelect></Narrow> },
  ] },
  { id: 'shadcn/popover', states: [
    { state: 'opens', draw: (s) => (
      <Popover>
        <PopoverTrigger render={<Button variant="outline" data-gallery-opens />}>{s.w.open}</PopoverTrigger>
        <PopoverContent><PopoverHeader><PopoverTitle>{s.w.help}</PopoverTitle><PopoverDescription>{s.long}</PopoverDescription></PopoverHeader><p>{s.money}</p></PopoverContent>
      </Popover>
    ) },
  ] },
  { id: 'shadcn/progress', states: [
    { state: 'variants', draw: (s) => <Stack>{[0, 45, 100].map((value) => <Progress key={value} value={value} aria-label={s.w.done} />)}</Stack> },
    { state: 'long', draw: (s) => <Progress value={45}><ProgressLabel>{s.long}</ProgressLabel><ProgressValue /></Progress> },
  ] },
  { id: 'shadcn/scroll-area', states: [
    { state: 'long', draw: (s) => <ScrollArea className="h-20 w-40"><p>{s.long}</p><p>{s.long}</p><p>{s.money}</p></ScrollArea> },
  ] },
  { id: 'shadcn/select', states: [
    { state: 'opens', draw: (s) => select(s, 'a') },
    { state: 'disabled', draw: (s) => select(s, 'b', true) },
    { state: 'long', draw: (s) => <Narrow>{select(s, 'c')}</Narrow> },
  ] },
  { id: 'shadcn/separator', textless: true, states: [
    { state: 'variants', draw: () => <Stack><Separator /><div className="flex h-8 gap-2"><Separator orientation="vertical" /></div></Stack> },
  ] },
  { id: 'shadcn/skeleton', textless: true, states: [{ state: 'loading', draw: () => <Stack><Skeleton className="h-4 w-1/2" /><Skeleton className="h-9 w-28" /></Stack> }] },
  { id: 'shadcn/spinner', textless: true, states: [{ state: 'loading', draw: () => <Spinner /> }] },
  { id: 'shadcn/table', states: [
    { state: 'long', draw: (s) => (
      <Table>
        <TableCaption>{s.w.helpText}</TableCaption>
        <TableHeader><TableRow><TableHead>{s.w.item}</TableHead><TableHead className="text-right">{s.w.amount}</TableHead></TableRow></TableHeader>
        <TableBody><TableRow><TableCell>{s.w.itemA}</TableCell><TableCell className="text-right">{s.money}</TableCell></TableRow><TableRow data-state="selected"><TableCell>{s.long}</TableCell><TableCell className="text-right">{s.money}</TableCell></TableRow></TableBody>
        <TableFooter><TableRow><TableCell>{s.w.total}</TableCell><TableCell className="text-right">{s.money}</TableCell></TableRow></TableFooter>
      </Table>
    ) },
  ] },
  { id: 'shadcn/tabs', states: [
    { state: 'variants', draw: (s) => <Stack>{(['default', 'line'] as const).map((variant) => (
      <Tabs key={variant} defaultValue="a"><TabsList variant={variant}><TabsTrigger value="a">{s.w.itemA}</TabsTrigger><TabsTrigger value="b">{s.w.itemB}</TabsTrigger><TabsTrigger value="c" disabled>{s.w.done}</TabsTrigger></TabsList><TabsContent value="a">{s.w.helpText}</TabsContent><TabsContent value="b">{s.money}</TabsContent></Tabs>
    ))}</Stack> },
    { state: 'long', draw: (s) => <Tabs defaultValue="a"><TabsList><TabsTrigger value="a">{s.long}</TabsTrigger></TabsList><TabsContent value="a">{s.money}</TabsContent></Tabs> },
  ] },
  { id: 'shadcn/toggle-group', states: [
    { state: 'variants', draw: (s) => <Stack>{([null, 'a', 'b'] as const).map((value) => (
      <ToggleGroup key={String(value)} aria-label={s.w.item} value={value} onValueChange={() => undefined}><ToggleGroupItem value="a">{s.w.itemA}</ToggleGroupItem><ToggleGroupItem value="b" tone="foreground">{s.w.itemB}</ToggleGroupItem></ToggleGroup>
    ))}</Stack> },
    { state: 'disabled', draw: (s) => <ToggleGroup aria-label={s.w.item} value="a" onValueChange={() => undefined} disabled><ToggleGroupItem value="a">{s.w.itemA}</ToggleGroupItem><ToggleGroupItem value="b">{s.w.itemB}</ToggleGroupItem></ToggleGroup> },
    { state: 'long', draw: (s) => <Narrow><ToggleGroup aria-label={s.w.item} value="b" onValueChange={() => undefined}><ToggleGroupItem value="a">{s.w.itemA}</ToggleGroupItem><ToggleGroupItem value="b">{s.w.itemB}</ToggleGroupItem></ToggleGroup></Narrow> },
  ] },
  { id: 'shadcn/tooltip', states: [
    { state: 'opens', draw: (s) => <Tooltip><TooltipTrigger render={<Button variant="outline" data-gallery-hover />}>{s.w.hover}</TooltipTrigger><TooltipContent>{s.long}</TooltipContent></Tooltip> },
  ] },
];
