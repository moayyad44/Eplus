"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var notify_exports = {};
__export(notify_exports, {
  notifyPermission: () => notifyPermission,
  notifyUsers: () => notifyUsers,
  usersWithPermission: () => usersWithPermission
});
module.exports = __toCommonJS(notify_exports);
var import_prisma = require("./prisma");
async function usersWithPermission(perm, db = import_prisma.prisma) {
  const users = await db.user.findMany({
    where: { isActive: true, deletedAt: null },
    select: {
      id: true,
      role: { select: { permissions: { where: { permissionKey: perm }, select: { permissionKey: true } } } },
      permissionOverrides: { where: { permissionKey: perm } }
    }
  });
  return users.filter((u) => {
    const o = u.permissionOverrides[0];
    return o ? o.allow : u.role.permissions.length > 0;
  }).map((u) => u.id);
}
async function notifyUsers(userIds, n, db = import_prisma.prisma) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return 0;
  const res = await db.notification.createMany({
    data: ids.map((userId) => ({ userId, ...n })),
    skipDuplicates: true
  });
  return res.count;
}
async function notifyPermission(perm, n, db = import_prisma.prisma, exceptUserId) {
  const ids = (await usersWithPermission(perm, db)).filter((id) => id !== exceptUserId);
  return notifyUsers(ids, n, db);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  notifyPermission,
  notifyUsers,
  usersWithPermission
});
