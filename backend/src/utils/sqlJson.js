/** Truy van truong ben trong cot JSON cua MySQL (vd metadata.tags) ma van an toan voi tham so. */

import sequelize from "../config/database.js";

/**
 * Gia tri (da bo ngoac kep) cua 1 truong trong cot JSON: JSON_UNQUOTE(JSON_EXTRACT(col, '$.path')).
 * Phai dung literal cho duong dan: Sequelize doi "$" trong tham so fn() thanh "$$".
 */
export const jsonField = (column, field) => {
  // Ten truong noi thang vao SQL nen chi cho phep chu/so/gach duoi
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) throw new Error(`Tên trường JSON không hợp lệ: ${field}`);
  return sequelize.fn(
    "JSON_UNQUOTE",
    sequelize.fn("JSON_EXTRACT", sequelize.col(column), sequelize.literal(`'$.${field}'`))
  );
};

/** Dieu kien WHERE: cot JSON co truong `field` bang `value` */
export const jsonFieldEquals = (column, field, value) => sequelize.where(jsonField(column, field), String(value));
