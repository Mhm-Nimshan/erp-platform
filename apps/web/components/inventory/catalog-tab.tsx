'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Barcode, Layers, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatMoney } from '@/lib/utils';
import {
  formatProductType,
  productTypeTone,
  useInventoryCategories,
  useInventoryUnits,
  type BarcodeLookupResult,
  type Category,
  type Product,
  type ProductType,
  type Unit,
} from './types';

export function CatalogTab() {
  const { can } = useSession();
  const canManage = can('inventory.products.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const categoriesLookup = useInventoryCategories();
  const unitsLookup = useInventoryUnits();

  // Barcode lookup
  const [barcodeInput, setBarcodeInput] = React.useState('');
  const [barcodeResult, setBarcodeResult] = React.useState<BarcodeLookupResult | null>(null);
  const [barcodeError, setBarcodeError] = React.useState<string | null>(null);

  // Products list
  const [prodQuery, setProdQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: 'name' });
  const [prodQ, setProdQ] = React.useState('');
  const [catFilter, setCatFilter] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState<'' | ProductType>('');

  // Product modal
  const [prodOpen, setProdOpen] = React.useState(false);
  const [editProd, setEditProd] = React.useState<Product | null>(null);
  const [pCode, setPCode] = React.useState('');
  const [pName, setPName] = React.useState('');
  const [pDesc, setPDesc] = React.useState('');
  const [pCatId, setPCatId] = React.useState('');
  const [pUnitId, setPUnitId] = React.useState('');
  const [pType, setPType] = React.useState<ProductType>('finished_good');
  const [pStockTracked, setPStockTracked] = React.useState(true);
  const [pCost, setPCost] = React.useState('0');
  const [pSell, setPSell] = React.useState('0');
  const [pBarcode, setPBarcode] = React.useState('');
  const [pActive, setPActive] = React.useState(true);
  const [pError, setPError] = React.useState<string | null>(null);
  const [deleteProd, setDeleteProd] = React.useState<Product | null>(null);

  // Variants & Barcodes dialog
  const [variantProdId, setVariantProdId] = React.useState<string | null>(null);
  const [vSku, setVSku] = React.useState('');
  const [vName, setVName] = React.useState('');
  const [vCost, setVCost] = React.useState('');
  const [vSell, setVSell] = React.useState('');
  const [vBarcode, setVBarcode] = React.useState('');
  const [newBarcodeMap, setNewBarcodeMap] = React.useState<Record<string, string>>({});

  // Categories list & modal
  const [catQuery, setCatQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: 'name' });
  const [catOpen, setCatOpen] = React.useState(false);
  const [editCat, setEditCat] = React.useState<Category | null>(null);
  const [catCode, setCatCode] = React.useState('');
  const [catName, setCatName] = React.useState('');
  const [catParentId, setCatParentId] = React.useState('');
  const [catActive, setCatActive] = React.useState(true);
  const [catError, setCatError] = React.useState<string | null>(null);
  const [deleteCat, setDeleteCat] = React.useState<Category | null>(null);

  // Units list & modal
  const [unitQuery, setUnitQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: 'name' });
  const [unitOpen, setUnitOpen] = React.useState(false);
  const [editUnit, setEditUnit] = React.useState<Unit | null>(null);
  const [uCode, setUCode] = React.useState('');
  const [uName, setUName] = React.useState('');
  const [uDecimals, setUDecimals] = React.useState('2');
  const [uActive, setUActive] = React.useState(true);
  const [uError, setUError] = React.useState<string | null>(null);
  const [deleteUnit, setDeleteUnit] = React.useState<Unit | null>(null);

  const prodList = useQuery({
    queryKey: ['inventory', 'products', prodQuery, prodQ, catFilter, typeFilter],
    queryFn: () =>
      apiRequest<Product[], PageMeta>('/inventory/products', {
        query: {
          page: prodQuery.page,
          pageSize: prodQuery.pageSize,
          sort: prodQuery.sort,
          q: prodQ || undefined,
          categoryId: catFilter || undefined,
          productType: typeFilter || undefined,
          includeInactive: 'true',
        },
      }),
    placeholderData: (prev) => prev,
  });

  const catList = useQuery({
    queryKey: ['inventory', 'categories', catQuery],
    queryFn: () =>
      apiRequest<Category[], PageMeta>('/inventory/categories', {
        query: { page: catQuery.page, pageSize: catQuery.pageSize, sort: catQuery.sort, includeInactive: 'true' },
      }),
    placeholderData: (prev) => prev,
  });

  const unitList = useQuery({
    queryKey: ['inventory', 'units', unitQuery],
    queryFn: () =>
      apiRequest<Unit[], PageMeta>('/inventory/units', {
        query: { page: unitQuery.page, pageSize: unitQuery.pageSize, sort: unitQuery.sort, includeInactive: 'true' },
      }),
    placeholderData: (prev) => prev,
  });

  const variantProd = React.useMemo(
    () => prodList.data?.data.find((p) => p.id === variantProdId) ?? null,
    [prodList.data, variantProdId],
  );

  const invalidateCatalog = () => {
    void qc.invalidateQueries({ queryKey: ['inventory', 'products'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'categories'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'units'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'lookup'] });
  };

  const lookupBarcodeMut = useMutation({
    mutationFn: async (code: string) => (await api.get<BarcodeLookupResult>(`/inventory/barcodes/${encodeURIComponent(code.trim())}`)).data,
    onSuccess: (res) => {
      setBarcodeResult(res);
      setBarcodeError(null);
    },
    onError: (err) => {
      setBarcodeResult(null);
      setBarcodeError(errorMessage(err));
    },
  });

  const saveProduct = useMutation({
    mutationFn: () => {
      if (editProd) {
        return api.patch<Product>(`/inventory/products/${editProd.id}`, {
          version: editProd.version,
          code: pCode.trim(),
          name: pName.trim(),
          description: pDesc.trim() || null,
          categoryId: pCatId || null,
          unitId: pUnitId,
          productType: pType,
          isStockTracked: pStockTracked,
          costPrice: pCost.trim() || '0',
          sellingPrice: pSell.trim() || '0',
          barcode: pBarcode.trim() || null,
          isActive: pActive,
        });
      }
      return api.post<Product>('/inventory/products', {
        code: pCode.trim(),
        name: pName.trim(),
        description: pDesc.trim() || undefined,
        categoryId: pCatId || undefined,
        unitId: pUnitId,
        productType: pType,
        isStockTracked: pStockTracked,
        costPrice: pCost.trim() || '0',
        sellingPrice: pSell.trim() || '0',
        barcode: pBarcode.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setProdOpen(false);
      setEditProd(null);
      setPError(null);
      invalidateCatalog();
    },
    onError: (err) => setPError(errorMessage(err)),
  });

  const deleteProdMut = useMutation({
    mutationFn: (id: string) => api.delete(`/inventory/products/${id}`),
    onSuccess: (res) => {
      toast.success(res.message);
      setDeleteProd(null);
      invalidateCatalog();
    },
    onError: (err) => toast.error(err),
  });

  const addVariantMut = useMutation({
    mutationFn: () => {
      if (!variantProdId) throw new Error('No product selected');
      return api.post(`/inventory/products/${variantProdId}/variants`, {
        sku: vSku.trim(),
        name: vName.trim(),
        costPrice: vCost.trim() || undefined,
        sellingPrice: vSell.trim() || undefined,
        barcode: vBarcode.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setVSku('');
      setVName('');
      setVCost('');
      setVSell('');
      setVBarcode('');
      invalidateCatalog();
    },
    onError: (err) => toast.error(err),
  });

  const addBarcodeMut = useMutation({
    mutationFn: ({ variantId, code }: { variantId: string; code: string }) =>
      api.post(`/inventory/variants/${variantId}/barcodes`, { code: code.trim() }),
    onSuccess: (res, vars) => {
      toast.success(res.message);
      setNewBarcodeMap((cur) => ({ ...cur, [vars.variantId]: '' }));
      invalidateCatalog();
    },
    onError: (err) => toast.error(err),
  });

  const deleteBarcodeMut = useMutation({
    mutationFn: (id: string) => api.delete(`/inventory/barcodes/${id}`),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateCatalog();
    },
    onError: (err) => toast.error(err),
  });

  const saveCategory = useMutation({
    mutationFn: () => {
      if (editCat) {
        return api.patch<Category>(`/inventory/categories/${editCat.id}`, {
          version: editCat.version,
          code: catCode.trim(),
          name: catName.trim(),
          parentId: catParentId || null,
          isActive: catActive,
        });
      }
      return api.post<Category>('/inventory/categories', {
        code: catCode.trim(),
        name: catName.trim(),
        parentId: catParentId || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setCatOpen(false);
      setEditCat(null);
      setCatCode('');
      setCatName('');
      setCatParentId('');
      setCatActive(true);
      setCatError(null);
      invalidateCatalog();
    },
    onError: (err) => setCatError(errorMessage(err)),
  });

  const deleteCatMut = useMutation({
    mutationFn: (id: string) => api.delete(`/inventory/categories/${id}`),
    onSuccess: (res) => {
      toast.success(res.message);
      setDeleteCat(null);
      invalidateCatalog();
    },
    onError: (err) => toast.error(err),
  });

  const saveUnit = useMutation({
    mutationFn: () => {
      if (editUnit) {
        return api.patch<Unit>(`/inventory/units/${editUnit.id}`, {
          version: editUnit.version,
          code: uCode.trim(),
          name: uName.trim(),
          decimals: Number(uDecimals),
          isActive: uActive,
        });
      }
      return api.post<Unit>('/inventory/units', {
        code: uCode.trim(),
        name: uName.trim(),
        decimals: Number(uDecimals),
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setUnitOpen(false);
      setEditUnit(null);
      setUCode('');
      setUName('');
      setUDecimals('2');
      setUActive(true);
      setUError(null);
      invalidateCatalog();
    },
    onError: (err) => setUError(errorMessage(err)),
  });

  const deleteUnitMut = useMutation({
    mutationFn: (id: string) => api.delete(`/inventory/units/${id}`),
    onSuccess: (res) => {
      toast.success(res.message);
      setDeleteUnit(null);
      invalidateCatalog();
    },
    onError: (err) => toast.error(err),
  });

  const openCreateCategory = () => {
    setEditCat(null);
    setCatCode('');
    setCatName('');
    setCatParentId('');
    setCatActive(true);
    setCatError(null);
    setCatOpen(true);
  };

  const openEditCategory = (c: Category) => {
    setEditCat(c);
    setCatCode(c.code);
    setCatName(c.name);
    setCatParentId(c.parentId ?? '');
    setCatActive(c.isActive);
    setCatError(null);
    setCatOpen(true);
  };

  const openCreateUnit = () => {
    setEditUnit(null);
    setUCode('');
    setUName('');
    setUDecimals('2');
    setUActive(true);
    setUError(null);
    setUnitOpen(true);
  };

  const openEditUnit = (u: Unit) => {
    setEditUnit(u);
    setUCode(u.code);
    setUName(u.name);
    setUDecimals(String(u.decimals));
    setUActive(u.isActive);
    setUError(null);
    setUnitOpen(true);
  };

  const openCreateProduct = () => {
    setEditProd(null);
    setPCode('');
    setPName('');
    setPDesc('');
    setPCatId('');
    setPUnitId(unitsLookup.data?.[0]?.id ?? '');
    setPType('finished_good');
    setPStockTracked(true);
    setPCost('0');
    setPSell('0');
    setPBarcode('');
    setPActive(true);
    setPError(null);
    setProdOpen(true);
  };

  const openEditProduct = (p: Product) => {
    const defaultVariant = p.variants.find((v) => v.isDefault) ?? p.variants[0];
    const primaryBarcode = defaultVariant?.barcodes?.find((b) => b.isPrimary) ?? defaultVariant?.barcodes?.[0];
    setEditProd(p);
    setPCode(p.code);
    setPName(p.name);
    setPDesc(p.description ?? '');
    setPCatId(p.category?.id ?? '');
    setPUnitId(p.unit.id);
    setPType(p.productType ?? 'finished_good');
    setPStockTracked(p.isStockTracked);
    setPCost(p.costPrice);
    setPSell(p.sellingPrice);
    setPBarcode(primaryBarcode?.code ?? '');
    setPActive(p.isActive);
    setPError(null);
    setProdOpen(true);
  };

  const prodColumns: Column<Product>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (p) => <span className="font-mono text-xs">{p.code}</span> },
    {
      key: 'name',
      header: 'Product',
      sortKey: 'name',
      cell: (p) => (
        <div>
          <p className="font-medium">{p.name}</p>
          <p className="text-xs text-muted-foreground">{p.category?.name ?? 'Uncategorized'}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      cell: (p) => <Badge tone={productTypeTone(p.productType)}>{formatProductType(p.productType)}</Badge>,
    },
    { key: 'unit', header: 'Unit', cell: (p) => p.unit.code },
    { key: 'tracked', header: 'Tracking', cell: (p) => (p.isStockTracked ? <Badge tone="info">Stocked</Badge> : <Badge>Service</Badge>) },
    { key: 'cost', header: 'Cost', cell: (p) => <span className="font-mono">{formatMoney(p.costPrice)}</span> },
    { key: 'sell', header: 'Selling', cell: (p) => <span className="font-mono">{formatMoney(p.sellingPrice)}</span> },
    {
      key: 'variants',
      header: 'Variants',
      cell: (p) => (
        <Button variant="ghost" size="sm" onClick={() => setVariantProdId(p.id)}>
          <Layers className="h-3.5 w-3.5" aria-hidden="true" /> {p.variants.length}
        </Button>
      ),
    },
    { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (p) =>
        canManage ? (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" aria-label={`Edit ${p.name}`} onClick={() => openEditProduct(p)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Delete ${p.name}`} onClick={() => setDeleteProd(p)}>
              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          </div>
        ) : null,
    },
  ];

  const catColumns: Column<Category>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (c) => <span className="font-mono text-xs">{c.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (c) =>
        canManage ? (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" aria-label={`Edit category ${c.name}`} onClick={() => openEditCategory(c)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Delete category ${c.name}`} onClick={() => setDeleteCat(c)}>
              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          </div>
        ) : null,
    },
  ];

  const unitColumns: Column<Unit>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (u) => <span className="font-mono text-xs">{u.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (u) => <span className="font-medium">{u.name}</span> },
    { key: 'dec', header: 'Decimals', cell: (u) => u.decimals },
    { key: 'status', header: 'Status', cell: (u) => <StatusBadge status={u.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (u) =>
        canManage ? (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" aria-label={`Edit unit ${u.name}`} onClick={() => openEditUnit(u)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Delete unit ${u.name}`} onClick={() => setDeleteUnit(u)}>
              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Barcode Lookup */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Barcode className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle>Barcode Lookup</CardTitle>
          </div>
          <CardDescription>Scan or type a barcode to locate its product variant and effective pricing.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (barcodeInput.trim()) lookupBarcodeMut.mutate(barcodeInput);
            }}
          >
            <Input
              aria-label="Barcode"
              className="max-w-sm font-mono"
              placeholder="Enter barcode (e.g. 8901234567890)"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
            />
            <Button type="submit" variant="secondary" loading={lookupBarcodeMut.isPending}>
              <Search className="h-4 w-4" aria-hidden="true" /> Lookup
            </Button>
          </form>
          <FormError message={barcodeError} />
          {barcodeResult ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/30 p-3 text-sm">
              <div>
                <p className="font-medium">
                  {barcodeResult.product.name} — <span className="font-mono text-xs">{barcodeResult.variant.sku}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  Variant: {barcodeResult.variant.name} · Unit: {barcodeResult.product.unit.code} · Barcode: {barcodeResult.barcode.code}
                </p>
              </div>
              <div className="font-mono text-xs">
                Cost: <strong>{formatMoney(barcodeResult.variant.effectiveCostPrice)}</strong> · Sell:{' '}
                <strong>{formatMoney(barcodeResult.variant.effectiveSellingPrice)}</strong>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Products Table */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Products</CardTitle>
            <CardDescription>Master item catalog, variants, SKUs, and default pricing.</CardDescription>
          </div>
          {canManage ? (
            <Button onClick={openCreateProduct}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New product
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox
            value={prodQ}
            onChange={(v) => {
              setProdQ(v);
              setProdQuery((c) => ({ ...c, page: 1 }));
            }}
            label="Search products"
            placeholder="Search code, name, SKU"
          />
          <Select
            aria-label="Filter products by category"
            className="sm:w-48"
            value={catFilter}
            onChange={(e) => {
              setCatFilter(e.target.value);
              setProdQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All categories</option>
            {(categoriesLookup.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter products by type"
            className="sm:w-44"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as '' | ProductType);
              setProdQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All product types</option>
            <option value="raw_material">Raw Material</option>
            <option value="semi_finished">Semi-finished Item</option>
            <option value="finished_good">Complete Product</option>
          </Select>
        </div>
        <DataTable
          caption="Products"
          columns={prodColumns}
          rows={prodList.data?.data}
          meta={prodList.data?.meta}
          query={prodQuery}
          onQueryChange={(p) => setProdQuery((c) => ({ ...c, ...p }))}
          loading={prodList.isFetching}
          error={prodList.error}
          onRetry={() => void prodList.refetch()}
          rowKey={(p) => p.id}
          emptyTitle="No products found"
          emptyDescription="Add units of measure and products to build your inventory catalog."
        />
      </Card>

      {/* Categories & Units side by side */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Categories</CardTitle>
              <CardDescription>Product hierarchy for grouping and valuation reports.</CardDescription>
            </div>
            {canManage ? (
              <Button size="sm" onClick={openCreateCategory}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add category
              </Button>
            ) : null}
          </CardHeader>
          <DataTable
            caption="Categories"
            columns={catColumns}
            rows={catList.data?.data}
            meta={catList.data?.meta}
            query={catQuery}
            onQueryChange={(p) => setCatQuery((c) => ({ ...c, ...p }))}
            loading={catList.isFetching}
            error={catList.error}
            onRetry={() => void catList.refetch()}
            rowKey={(c) => c.id}
            emptyTitle="No categories"
          />
        </Card>

        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Units of Measure</CardTitle>
              <CardDescription>Measurement units and allowed decimal precision.</CardDescription>
            </div>
            {canManage ? (
              <Button size="sm" onClick={openCreateUnit}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add unit
              </Button>
            ) : null}
          </CardHeader>
          <DataTable
            caption="Units of measure"
            columns={unitColumns}
            rows={unitList.data?.data}
            meta={unitList.data?.meta}
            query={unitQuery}
            onQueryChange={(p) => setUnitQuery((c) => ({ ...c, ...p }))}
            loading={unitList.isFetching}
            error={unitList.error}
            onRetry={() => void unitList.refetch()}
            rowKey={(u) => u.id}
            emptyTitle="No units of measure"
          />
        </Card>
      </div>

      {/* Product Form Dialog */}
      <Dialog open={prodOpen} onOpenChange={(o) => { setProdOpen(o); if (!o) setEditProd(null); }}>
        <DialogContent title={editProd ? `Edit ${editProd.code}` : 'New product'} description="Configure item master details and pricing." className="max-w-xl">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveProduct.mutate();
            }}
          >
            <FormError message={pError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Product code" htmlFor="p-code" required>
                <Input id="p-code" required placeholder="e.g. SKU-100" value={pCode} onChange={(e) => setPCode(e.target.value)} />
              </Field>
              <Field label="Name" htmlFor="p-name" required>
                <Input id="p-name" required value={pName} onChange={(e) => setPName(e.target.value)} />
              </Field>
              <Field label="Product type" htmlFor="p-type" required hint="Raw materials and semi-finished items are BOM components; semi-finished items are made by a production unit; complete products can be purchased, manufactured, or sold.">
                <Select id="p-type" value={pType} onChange={(e) => setPType(e.target.value as ProductType)}>
                  <option value="finished_good">Complete Product</option>
                  <option value="semi_finished">Semi-finished Item (made by a production unit)</option>
                  <option value="raw_material">Raw Material</option>
                </Select>
              </Field>
              <Field label="Category" htmlFor="p-cat">
                <Select id="p-cat" value={pCatId} onChange={(e) => setPCatId(e.target.value)}>
                  <option value="">None</option>
                  {editProd?.category && !(categoriesLookup.data ?? []).some((c) => c.id === editProd.category?.id) ? (
                    <option value={editProd.category.id}>
                      {editProd.category.code} — {editProd.category.name}
                    </option>
                  ) : null}
                  {(categoriesLookup.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Unit of measure" htmlFor="p-unit" required>
                <Select id="p-unit" required value={pUnitId} onChange={(e) => setPUnitId(e.target.value)}>
                  <option value="">Select unit...</option>
                  {editProd && !(unitsLookup.data ?? []).some((u) => u.id === editProd.unit.id) ? (
                    <option value={editProd.unit.id}>
                      {editProd.unit.code} — {editProd.unit.name}
                    </option>
                  ) : null}
                  {(unitsLookup.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Cost price" htmlFor="p-cost">
                <Input id="p-cost" value={pCost} onChange={(e) => setPCost(e.target.value)} />
              </Field>
              <Field label="Selling price" htmlFor="p-sell">
                <Input id="p-sell" value={pSell} onChange={(e) => setPSell(e.target.value)} />
              </Field>
              <Field label="Default barcode (optional)" htmlFor="p-bar">
                <Input id="p-bar" value={pBarcode} onChange={(e) => setPBarcode(e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={pStockTracked} onChange={(e) => setPStockTracked(e.target.checked)} />
                Track inventory quantities for this product
              </label>
              {editProd ? (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={pActive} onChange={(e) => setPActive(e.target.checked)} />
                  Product is active
                </label>
              ) : null}
            </div>
            <Field label="Description" htmlFor="p-desc">
              <Textarea id="p-desc" rows={2} value={pDesc} onChange={(e) => setPDesc(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => { setProdOpen(false); setEditProd(null); }}>
                Cancel
              </Button>
              <Button type="submit" loading={saveProduct.isPending}>
                {editProd ? 'Save changes' : 'Create product'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Variants & Barcodes Dialog */}
      <Dialog open={!!variantProdId} onOpenChange={(o) => !o && setVariantProdId(null)}>
        <DialogContent
          title={variantProd ? `Variants & Barcodes — ${variantProd.name}` : 'Product variants'}
          description="Manage product SKUs and assigned barcodes."
          className="max-w-2xl"
        >
          {variantProd ? (
            <div className="space-y-4">
              <div className="divide-y divide-border rounded-md border border-border">
                {variantProd.variants.map((v) => (
                  <div key={v.id} className="space-y-2 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-medium">{v.sku}</span> — {v.name}
                        {v.isDefault ? <Badge tone="info" className="ml-2">Default</Badge> : null}
                      </div>
                      <span className="font-mono text-xs text-muted-foreground">
                        Cost {formatMoney(v.effectiveCostPrice ?? v.costPrice)} · Sell {formatMoney(v.effectiveSellingPrice ?? v.sellingPrice)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(v.barcodes ?? []).map((b) => (
                        <span key={b.id} className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs">
                          {b.code}
                          {canManage ? (
                            <button
                              type="button"
                              aria-label={`Delete barcode ${b.code}`}
                              className="text-muted-foreground hover:text-destructive"
                              onClick={() => deleteBarcodeMut.mutate(b.id)}
                            >
                              ×
                            </button>
                          ) : null}
                        </span>
                      ))}
                      {canManage ? (
                        <form
                          className="inline-flex items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const code = newBarcodeMap[v.id] ?? '';
                            if (code.trim()) addBarcodeMut.mutate({ variantId: v.id, code });
                          }}
                        >
                          <Input
                            aria-label={`New barcode for ${v.sku}`}
                            className="h-7 w-36 font-mono text-xs"
                            placeholder="Add barcode..."
                            value={newBarcodeMap[v.id] ?? ''}
                            onChange={(e) => setNewBarcodeMap((c) => ({ ...c, [v.id]: e.target.value }))}
                          />
                          <Button type="submit" size="sm" variant="secondary" className="h-7 px-2 text-xs">
                            Add
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
              {canManage ? (
                <form
                  className="space-y-3 rounded-md border border-border bg-muted/30 p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addVariantMut.mutate();
                  }}
                >
                  <p className="text-sm font-medium">Add variant</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="SKU" htmlFor="v-sku" required>
                      <Input id="v-sku" required value={vSku} onChange={(e) => setVSku(e.target.value)} />
                    </Field>
                    <Field label="Variant name" htmlFor="v-name" required>
                      <Input id="v-name" required value={vName} onChange={(e) => setVName(e.target.value)} />
                    </Field>
                    <Field label="Cost price override" htmlFor="v-cost">
                      <Input id="v-cost" placeholder="Inherit product cost" value={vCost} onChange={(e) => setVCost(e.target.value)} />
                    </Field>
                    <Field label="Selling price override" htmlFor="v-sell">
                      <Input id="v-sell" placeholder="Inherit product price" value={vSell} onChange={(e) => setVSell(e.target.value)} />
                    </Field>
                    <Field label="Barcode (optional)" htmlFor="v-bar">
                      <Input id="v-bar" value={vBarcode} onChange={(e) => setVBarcode(e.target.value)} />
                    </Field>
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" loading={addVariantMut.isPending}>
                      Add variant
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Category Form Dialog */}
      <Dialog open={catOpen} onOpenChange={(o) => { setCatOpen(o); if (!o) setEditCat(null); }}>
        <DialogContent
          title={editCat ? `Edit category — ${editCat.code}` : 'New category'}
          description={editCat ? 'Update category details, parent, or active status.' : 'Create a product category or subcategory.'}
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveCategory.mutate();
            }}
          >
            <FormError message={catError} />
            <Field label="Code" htmlFor="cat-code" required>
              <Input id="cat-code" required placeholder="e.g. ELEC" value={catCode} onChange={(e) => setCatCode(e.target.value.toUpperCase())} />
            </Field>
            <Field label="Name" htmlFor="cat-name" required>
              <Input id="cat-name" required placeholder="e.g. Electronics" value={catName} onChange={(e) => setCatName(e.target.value)} />
            </Field>
            <Field label="Parent category (optional)" htmlFor="cat-parent">
              <Select id="cat-parent" value={catParentId} onChange={(e) => setCatParentId(e.target.value)}>
                <option value="">Root category</option>
                {(categoriesLookup.data ?? [])
                  .filter((c) => !editCat || c.id !== editCat.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
              </Select>
            </Field>
            {editCat ? (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={catActive} onChange={(e) => setCatActive(e.target.checked)} />
                Category is active
              </label>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => { setCatOpen(false); setEditCat(null); }}>
                Cancel
              </Button>
              <Button type="submit" loading={saveCategory.isPending}>
                {editCat ? 'Save changes' : 'Create category'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Unit Form Dialog */}
      <Dialog open={unitOpen} onOpenChange={(o) => { setUnitOpen(o); if (!o) setEditUnit(null); }}>
        <DialogContent
          title={editUnit ? `Edit unit — ${editUnit.code}` : 'New unit of measure'}
          description="Define a unit code and allowed decimal precision (0 to 4)."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveUnit.mutate();
            }}
          >
            <FormError message={uError} />
            <Field label="Code" htmlFor="u-code" required>
              <Input id="u-code" required placeholder="e.g. PCS, KG, L" value={uCode} onChange={(e) => setUCode(e.target.value.toUpperCase())} />
            </Field>
            <Field label="Name" htmlFor="u-name" required>
              <Input id="u-name" required placeholder="e.g. Pieces" value={uName} onChange={(e) => setUName(e.target.value)} />
            </Field>
            <Field label="Decimals (0-4)" htmlFor="u-dec">
              <Input id="u-dec" type="number" min={0} max={4} value={uDecimals} onChange={(e) => setUDecimals(e.target.value)} />
            </Field>
            {editUnit ? (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={uActive} onChange={(e) => setUActive(e.target.checked)} />
                Unit is active
              </label>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => { setUnitOpen(false); setEditUnit(null); }}>
                Cancel
              </Button>
              <Button type="submit" loading={saveUnit.isPending}>
                {editUnit ? 'Save changes' : 'Create unit'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteCat}
        onOpenChange={(o) => !o && setDeleteCat(null)}
        title="Delete category"
        description={deleteCat ? `Delete category ${deleteCat.code} (${deleteCat.name})? Categories assigned to products or with subcategories cannot be deleted.` : undefined}
        confirmLabel="Delete"
        destructive
        loading={deleteCatMut.isPending}
        onConfirm={() => {
          if (deleteCat) deleteCatMut.mutate(deleteCat.id);
        }}
      />

      <ConfirmDialog
        open={!!deleteUnit}
        onOpenChange={(o) => !o && setDeleteUnit(null)}
        title="Delete unit of measure"
        description={deleteUnit ? `Delete unit ${deleteUnit.code} (${deleteUnit.name})? Units currently used by products or conversions cannot be deleted.` : undefined}
        confirmLabel="Delete"
        destructive
        loading={deleteUnitMut.isPending}
        onConfirm={() => {
          if (deleteUnit) deleteUnitMut.mutate(deleteUnit.id);
        }}
      />

      <ConfirmDialog
        open={!!deleteProd}
        onOpenChange={(o) => !o && setDeleteProd(null)}
        title="Delete product"
        description={deleteProd ? `Delete product ${deleteProd.code} (${deleteProd.name})?` : undefined}
        confirmLabel="Delete"
        destructive
        loading={deleteProdMut.isPending}
        onConfirm={() => {
          if (deleteProd) deleteProdMut.mutate(deleteProd.id);
        }}
      />
    </div>
  );
}
