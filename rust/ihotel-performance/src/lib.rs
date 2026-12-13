use chrono::{DateTime, Duration, FixedOffset, NaiveDate};
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

fn rows<'a>(input: &'a Value, key: &str) -> &'a [Value] {
    input.get(key).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn number(value: &Value, key: &str) -> f64 {
    value.get(key).and_then(|v| {
        v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok()))
    }).unwrap_or(0.0)
}

fn nairobi_date(value: &str) -> Option<String> {
    let parsed = DateTime::parse_from_rfc3339(value).ok()?;
    let offset = FixedOffset::east_opt(3 * 60 * 60)?;
    Some(parsed.with_timezone(&offset).date_naive().format("%Y-%m-%d").to_string())
}

fn compute(input: &Value) -> Result<Value, String> {
    let day_text = input.get("day").and_then(Value::as_str).ok_or("Missing day")?;
    let day = NaiveDate::parse_from_str(day_text, "%Y-%m-%d").map_err(|_| "Invalid day")?;
    let orders = rows(input, "orders");
    let rooms = rows(input, "rooms");
    let stock = rows(input, "stock");

    let mut daily_cents = [0_i64; 7];
    let mut today_cents = 0_i64;
    let mut today_orders = 0_usize;
    let mut open_orders = 0_usize;

    for order in orders {
        let status = text(order, "status");
        if matches!(status, "New" | "Preparing" | "Ready") {
            open_orders += 1;
        }
        if status == "Cancelled" {
            continue;
        }
        if let Some(order_day) = nairobi_date(text(order, "created_at")) {
            if let Ok(date) = NaiveDate::parse_from_str(&order_day, "%Y-%m-%d") {
                let age = (day - date).num_days();
                if (0..=6).contains(&age) {
                    let cents = (number(order, "total") * 100.0).round() as i64;
                    daily_cents[(6 - age) as usize] += cents;
                    if age == 0 {
                        today_cents += cents;
                        today_orders += 1;
                    }
                }
            }
        }
    }

    let mut occupied = 0_usize;
    let mut ready = 0_usize;
    let mut dirty = 0_usize;
    for room in rooms {
        match text(room, "status") {
            "Occupied" => occupied += 1,
            "Available" => ready += 1,
            "Dirty" => dirty += 1,
            _ => {}
        }
    }

    let mut low = Vec::new();
    let mut expired = Vec::new();
    let mut stock_value = 0.0_f64;
    for batch in stock {
        let quantity = number(batch, "quantity");
        let threshold = number(batch, "low_stock");
        let unit_cost = number(batch, "unit_cost");
        stock_value += quantity * unit_cost;
        if quantity <= threshold {
            low.push(batch.clone());
        }
        let expiry = text(batch, "expiry_date");
        if quantity > 0.0 && !expiry.is_empty() && expiry <= day_text {
            expired.push(batch.clone());
        }
    }

    let days: Vec<Value> = (0..7).map(|index| {
        let date = day - Duration::days((6 - index) as i64);
        json!({
            "date": date.format("%Y-%m-%d").to_string(),
            "value": daily_cents[index] as f64 / 100.0
        })
    }).collect();

    Ok(json!({
        "todayValue": today_cents as f64 / 100.0,
        "todayOrders": today_orders,
        "openOrders": open_orders,
        "occupied": occupied,
        "occupancy": if rooms.is_empty() { Value::Null } else { json!((100 * occupied + rooms.len() / 2) / rooms.len()) },
        "ready": ready,
        "dirty": dirty,
        "low": low,
        "expired": expired,
        "stockValue": stock_value,
        "days": days
    }))
}

#[wasm_bindgen]
pub fn dashboard_summary(input: &str) -> Result<String, JsValue> {
    let value: Value = serde_json::from_str(input)
        .map_err(|error| JsValue::from_str(&format!("Invalid dashboard input: {error}")))?;
    let summary = compute(&value).map_err(|error| JsValue::from_str(&error))?;
    serde_json::to_string(&summary)
        .map_err(|error| JsValue::from_str(&format!("Could not encode dashboard summary: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregates_nairobi_day_boundaries_and_excludes_cancelled_orders() {
        let input = json!({
            "day": "2026-12-13",
            "orders": [
                {"status":"New","total":100.25,"created_at":"2026-12-12T22:30:00Z"},
                {"status":"Cancelled","total":50,"created_at":"2026-12-13T08:00:00+03:00"},
                {"status":"Ready","total":20,"created_at":"2026-12-13T08:00:00+03:00"}
            ],
            "rooms": [{"status":"Occupied"},{"status":"Available"},{"status":"Dirty"}],
            "stock": [
                {"name":"Tea","quantity":2,"low_stock":3,"unit_cost":10,"expiry_date":"2026-12-12"},
                {"name":"Rice","quantity":5,"low_stock":2,"unit_cost":4,"expiry_date":"2027-01-01"}
            ]
        });
        let result = compute(&input).unwrap();
        assert_eq!(result["todayValue"], 120.25);
        assert_eq!(result["todayOrders"], 2);
        assert_eq!(result["openOrders"], 2);
        assert_eq!(result["occupied"], 1);
        assert_eq!(result["occupancy"], 33);
        assert_eq!(result["ready"], 1);
        assert_eq!(result["dirty"], 1);
        assert_eq!(result["low"].as_array().unwrap().len(), 1);
        assert_eq!(result["expired"].as_array().unwrap().len(), 1);
        assert_eq!(result["stockValue"], 40.0);
        assert_eq!(result["days"].as_array().unwrap().len(), 7);
        assert_eq!(result["days"][6]["date"], "2026-12-13");
    }

    #[test]
    fn empty_room_set_has_no_occupancy_percentage() {
        let input = json!({"day":"2026-12-13","orders":[],"rooms":[],"stock":[]});
        assert!(compute(&input).unwrap()["occupancy"].is_null());
    }
}
