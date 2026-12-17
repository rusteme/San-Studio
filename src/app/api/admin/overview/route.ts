import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped, getDemoStats } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { canReadModule, getAdminSessionFromRequest } from "@/lib/rbac";
import { todayAlmatyDate } from "@/lib/timezone";

export const dynamic = "force-dynamic";

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? "").replace(/^(?=\s*[=+@-])/,"'");
  return `"${str.replace(/"/g, '""')}"`;
}

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReadModule(session.role, "dashboard")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const exportFormat = new URL(req.url).searchParams.get("export");

  // Revenue strictly calculated ONLY from confirmed payments
  const confirmedRevRow = db
    .prepare("SELECT COALESCE(SUM(amount_kzt), 0) as total, COUNT(*) as cnt FROM (SELECT amount_kzt FROM payments WHERE is_demo=0 AND status = 'confirmed' UNION ALL SELECT amount_kzt FROM whatsapp_receipts)")
    .get() as { total: number; cnt: number };

  const expenseRow = db
    .prepare("SELECT COALESCE(SUM(amount_kzt), 0) as total FROM expenses WHERE is_demo=0")
    .get() as { total: number };

  const revenueKzt = confirmedRevRow.total;
  const expensesKzt = expenseRow.total;
  const netProfitKzt = revenueKzt - expensesKzt;
  const averageCheckKzt = confirmedRevRow.cnt > 0 ? Math.round(revenueKzt / confirmedRevRow.cnt) : 0;

  // Revenue by Service (confirmed payments linked to appointments)
  const revenueByService = db
    .prepare(
      `SELECT s.id, s.name_kk, s.name_ru, COALESCE(SUM(p.amount_kzt), 0) as revenue_kzt, COUNT(p.id) as payments_count
       FROM payments p
       JOIN appointments a ON a.id = p.appointment_id
       JOIN services s ON s.id = a.primary_service_id
       WHERE p.is_demo=0 AND a.is_demo=0 AND p.status = 'confirmed'
       GROUP BY s.id
       ORDER BY revenue_kzt DESC`
    )
    .all();

  // Revenue by Specialist (confirmed payments linked to appointments)
  const revenueBySpecialist = db
    .prepare(
      `SELECT st.id, st.full_name, COALESCE(SUM(p.amount_kzt), 0) as revenue_kzt, COUNT(p.id) as visits_count
       FROM payments p
       JOIN appointments a ON a.id = p.appointment_id
       JOIN staff st ON st.id = a.staff_id
       WHERE p.is_demo=0 AND a.is_demo=0 AND p.status = 'confirmed'
       GROUP BY st.id
       ORDER BY revenue_kzt DESC`
    )
    .all();

  // New vs Returning Customers (based on total non-cancelled appointments)
  const customerVisitCounts = db
    .prepare(
      `SELECT customer_id, COUNT(*) as visits
       FROM appointments
       WHERE is_demo=0 AND status != 'cancelled'
       GROUP BY customer_id`
    )
    .all() as Array<{ customer_id: string; visits: number }>;

  let newCustomersCount = 0;
  let returningCustomersCount = 0;
  for (const row of customerVisitCounts) {
    if (row.visits <= 1) newCustomersCount++;
    else returningCustomersCount++;
  }

  // Export Finance CSV or Excel-compatible XML SpreadsheetML (.xls)
  if (exportFormat === "csv" || exportFormat === "xls") {
    if (!canReadModule(session.role, "finance")) {
      return NextResponse.json({ error: "Forbidden: finance access required" }, { status: 403 });
    }
    const paymentRows = db
      .prepare(
        `SELECT p.id, p.created_at, p.confirmed_at, p.amount_kzt, p.method, p.status,
                c.full_name as customer_name, c.phone as customer_phone,
                a.booking_code, s.name_ru as service_name, st.full_name as staff_name
         FROM payments p
         JOIN customers c ON c.id = p.customer_id
         LEFT JOIN appointments a ON a.id = p.appointment_id
         LEFT JOIN services s ON s.id = a.primary_service_id
         LEFT JOIN staff st ON st.id = a.staff_id
         WHERE p.is_demo=0
         UNION ALL SELECT w.block_id,w.confirmed_at,w.confirmed_at,w.amount_kzt,w.method,'confirmed','','','WhatsApp','WhatsApp',st.full_name FROM whatsapp_receipts w JOIN blocked_slots b ON b.id=w.block_id JOIN staff st ON st.id=b.staff_id ORDER BY 2 DESC`
      )
      .all() as Array<Record<string, unknown>>;

    if (exportFormat === "csv") {
      const headers = ["Payment ID", "Date", "Booking Code", "Customer", "Phone", "Service", "Specialist", "Method", "Status", "Amount (KZT)"];
      const lines = [
        headers.map(escapeCsvCell).join(","),
        ...paymentRows.map((r) =>
          [
            r.id,
            r.confirmed_at || r.created_at,
            r.booking_code || "-",
            r.customer_name,
            r.customer_phone,
            r.service_name || "-",
            r.staff_name || "-",
            r.method,
            r.status,
            r.amount_kzt,
          ]
            .map(escapeCsvCell)
            .join(",")
        ),
      ];
      return new NextResponse("\uFEFF" + lines.join("\r\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="san-studio-finance-${todayAlmatyDate()}.csv"`,
        },
      });
    }

    // Excel SpreadsheetML (.xls) — opens natively in Microsoft Excel with KZT formatting and Cyrillic support
    const xmlRows = paymentRows
      .map(
        (r) => `<Row>
          <Cell><Data ss:Type="String">${String(r.booking_code || "-")}</Data></Cell>
          <Cell><Data ss:Type="String">${String(r.confirmed_at || r.created_at)}</Data></Cell>
          <Cell><Data ss:Type="String">${String(r.customer_name || "")}</Data></Cell>
          <Cell><Data ss:Type="String">${String(r.service_name || "-")}</Data></Cell>
          <Cell><Data ss:Type="String">${String(r.staff_name || "-")}</Data></Cell>
          <Cell><Data ss:Type="String">${String(r.method)}</Data></Cell>
          <Cell><Data ss:Type="String">${String(r.status)}</Data></Cell>
          <Cell><Data ss:Type="Number">${Number(r.amount_kzt || 0)}</Data></Cell>
        </Row>`
      )
      .join("");

    const excelXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Finance Report">
    <Table>
      <Row>
        <Cell><Data ss:Type="String">Booking Code</Data></Cell>
        <Cell><Data ss:Type="String">Confirmed Date</Data></Cell>
        <Cell><Data ss:Type="String">Customer</Data></Cell>
        <Cell><Data ss:Type="String">Service</Data></Cell>
        <Cell><Data ss:Type="String">Specialist</Data></Cell>
        <Cell><Data ss:Type="String">Method</Data></Cell>
        <Cell><Data ss:Type="String">Status</Data></Cell>
        <Cell><Data ss:Type="String">Amount (KZT)</Data></Cell>
      </Row>
      ${xmlRows}
    </Table>
  </Worksheet>
</Workbook>`;

    return new NextResponse(excelXml, {
      headers: {
        "Content-Type": "application/vnd.ms-excel; charset=utf-8",
        "Content-Disposition": `attachment; filename="san-studio-finance-${todayAlmatyDate()}.xls"`,
      },
    });
  }

  const totalAppointments = (db.prepare("SELECT COUNT(*) as c FROM appointments WHERE is_demo=0").get() as { c: number }).c;
  const activeCustomers = (db.prepare("SELECT COUNT(*) as c FROM customers WHERE is_demo=0").get() as { c: number }).c;
  const pendingAppointments = (db.prepare("SELECT COUNT(*) as c FROM appointments WHERE is_demo=0 AND status = 'pending'").get() as { c: number }).c;
  const lowStockCount = (db.prepare("SELECT COUNT(*) as c FROM inventory WHERE is_demo=0 AND quantity <= min_threshold").get() as { c: number }).c;

  const finance=canReadModule(session.role,"finance");
  return NextResponse.json({
    kpis: {
      ...(finance?{revenueKzt,expensesKzt,netProfitKzt,averageCheckKzt,confirmedPaymentsCount:confirmedRevRow.cnt}:{}),
      totalAppointments,
      pendingAppointments,
      activeCustomers,
      newCustomersCount,
      returningCustomersCount,
      lowStockCount,
    },
    revenueByService:finance?revenueByService:[],
    revenueBySpecialist:finance?revenueBySpecialist:[],
    demoStats: getDemoStats(),
  });
}
