const { Op } = require('sequelize');
const { sequelize, Product } = require('../models');
const { PackagingMaterial: Material, PackagingIssue: Issue } = require('../models/BusinessExpenses');
const { expenseError, positiveAmount, money, decimal } = require('./businessExpenseRules');
const { optionalId, reportingRange, text } = require('./businessExpensesService');

const product = { model: Product, as: 'product', attributes: ['id', 'name', 'internalName', 'article'] };
const units = ['piece', 'meter', 'roll'];

async function saveMaterial(id, input) {
  const productId = optionalId(input.productId);
  if (!units.includes(input.unit)) throw expenseError('Выберите единицу измерения');
  const unitCost = positiveAmount(input.unitCost);
  if (!productId || !await Product.findOne({ where: { id: productId, isActive: true } })) throw expenseError('Выберите товар CRM');
  if (!id) return Material.create({ productId, unit: input.unit, unitCost });
  const material = await Material.findByPk(id);
  if (!material) throw expenseError('Материал не найден', 404);
  return material.update({ unitCost, active: input.active !== false });
}

async function list(month, from, to) {
  const { start, end } = reportingRange(month, from, to);
  const [materials, issues] = await Promise.all([
    Material.findAll({ include: [product], order: [['active', 'DESC'], ['id', 'ASC']] }),
    Issue.findAll({
      where: { createdAt: { [Op.gte]: new Date(start + 'T00:00:00+05:00'), [Op.lt]: new Date(end + 'T00:00:00+05:00') } },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
    }),
  ]);
  return { materials, issues, total: decimal(issues.reduce((sum, row) => row.cancelledAt ? sum : sum + money(row.cost), 0n)) };
}

async function issue(input, user) {
  const { requestId, lines } = input;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)
    || !Array.isArray(lines) || !lines.length || lines.length > 100) throw expenseError('Добавьте материалы для выдачи');
  const amounts = new Map();
  for (const line of lines) {
    const id = optionalId(line.materialId);
    if (!id || amounts.has(id) || typeof line.quantity !== 'string' || !/^\d{1,8}(\.\d{1,3})?$/.test(line.quantity)
      || Number(line.quantity) === 0) throw expenseError('Проверьте количество материалов');
    amounts.set(id, Number(line.quantity).toFixed(3));
  }
  return sequelize.transaction(async (transaction) => {
    const materials = await Material.findAll({
      where: { id: [...amounts.keys()] }, order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE,
    });
    const existing = await Issue.findAll({ where: { requestId }, transaction });
    if (existing.length) {
      if (existing.length !== amounts.size || existing.some((row) => row.quantity !== amounts.get(row.materialId) || row.actorId !== user.id)) {
        throw expenseError('Этот номер выдачи уже использован', 409);
      }
      return existing.map(({ id }) => id);
    }
    if (materials.length !== amounts.size || materials.some((row) => !row.active)) throw expenseError('Один из материалов недоступен');
    const products = await Product.findAll({ where: { id: materials.map((row) => row.productId), isActive: true }, transaction });
    const names = new Map(products.map((item) => [item.id, item.internalName || item.name]));
    const entries = materials.map((material) => {
      const quantity = amounts.get(material.id);
      const scaled = BigInt(quantity.replace('.', ''));
      if (!names.has(material.productId)) throw expenseError('Один из товаров недоступен');
      if (material.unit !== 'meter' && scaled % 1000n) throw expenseError('Штуки и рулоны указываются целым числом');
      const cost = decimal((money(material.unitCost) * scaled + 500n) / 1000n);
      if (cost.length > 16) throw expenseError('Стоимость выдачи превышает допустимую сумму');
      return {
        requestId, materialId: material.id, materialName: names.get(material.productId), unit: material.unit,
        unitCost: material.unitCost, quantity, cost, actorId: user.id, actorName: user.name,
      };
    });
    return (await Issue.bulkCreate(entries, { transaction })).map(({ id }) => id);
  });
}

async function cancel(id, reason, user) {
  const cancelReason = text(reason, 500, true);
  const [count] = await Issue.update({ cancelledAt: new Date(), cancelledBy: user.name, cancelReason }, { where: { id, cancelledAt: null } });
  if (!count && !await Issue.findByPk(id)) throw expenseError('Выдача не найдена', 404);
}

module.exports = { saveMaterial, list, issue, cancel };
