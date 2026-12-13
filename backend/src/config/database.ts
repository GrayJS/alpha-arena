import path from 'path';
import fs from 'fs';
import { Sequelize } from 'sequelize';
import dotenv from 'dotenv';

dotenv.config();

const dialect = (process.env.DB_DIALECT || 'postgres').toLowerCase();

function createSequelizeInstance(): Sequelize {
  const commonLogging = (msg: string) => {
    if (process.env.SQL_LOG === 'true') {
      console.log(msg);
    }
  };

  if (dialect === 'sqlite') {
    const storagePath =
      process.env.DB_STORAGE || path.resolve(process.cwd(), 'data', 'alpha_arena.sqlite');
    const dir = path.dirname(storagePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return new Sequelize({
      dialect: 'sqlite',
      storage: storagePath,
      logging: commonLogging,
      define: {
        timestamps: true,
        underscored: false,
        freezeTableName: true
      }
    });
  }

  return new Sequelize({
    database: process.env.DB_NAME || 'alpha_arena',
    username: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    dialect: 'postgres',
    logging: commonLogging,
    pool: {
      max: 5,
      min: 0,
      acquire: 30000,
      idle: 10000
    },
    define: {
      timestamps: true,
      underscored: false,
      freezeTableName: true
    }
  });
}

export const sequelize = createSequelizeInstance();
export const dbDialect = dialect;
