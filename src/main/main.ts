/* eslint global-require: off, no-console: off, promise/always-return: off */

/**
 * This module executes inside of electron's main process. You can start
 * electron renderer process from here and communicate with the other processes
 * through IPC.
 *
 * When running `npm run build` or `npm run build:main`, this file is compiled to
 * `./src/main.js` using webpack. This gives us some performance wins.
 */
import path from 'path';
import fs from 'fs';
import { app, BrowserWindow, shell, screen, ipcMain, Menu, MenuItem, IpcMainEvent, MenuItemConstructorOptions, dialog, OpenDialogOptions } from 'electron';
import { autoUpdater } from 'electron-updater';
import log from 'electron-log';
import { _readdirSyncWithStat, resolveHtmlPath } from './utils';
import { CompareItem, DirentExt, ResultMap, SerializableMenuItem } from '../common/Types';
import { CompareFolder } from './compare/CompareFolder';
import { Channels } from './preload';
import { Menubar } from './Menubar';
import { StringUtil } from '../common/util/StringUtil';
import PotDb from 'potdb';
import default_configs, { ConfigsType } from './configs';
import iconv from 'iconv-lite';
import Diff from '../lib/mergely/Diff';
import DiffParser from '../lib/mergely/DiffParser';

class AppUpdater {
  constructor() {
    log.transports.file.level = 'info';
    autoUpdater.logger = log;
    autoUpdater.checkForUpdatesAndNotify();
  }
}

class MainWindow {
  browserWindow: BrowserWindow | null = null;
  preferences: BrowserWindow;
  isDebug: boolean = false;
  menubar: Menubar;

  constructor() {
    if(process.env.NODE_ENV === 'production') {
      const sourceMapSupport = require('source-map-support');
      sourceMapSupport.install();
    }

    this.isDebug =
      process.env.NODE_ENV === 'development' || process.env.DEBUG_PROD === 'true';

    if(this.isDebug) {
      require('electron-debug')();
    }
  }

  installExtensions = async () => {
    const installer = require('electron-devtools-installer');
    const forceDownload = !!process.env.UPGRADE_EXTENSIONS;
    const extensions = ['REACT_DEVELOPER_TOOLS'];

    return installer
      .default(
        extensions.map((name) => installer[name]),
        forceDownload,
      )
      .catch(console.log);
  };

  getMaxScreenSize = () => {
    let rect = { x: -1, y: -1, height: -1, width: -1 };
    const _screen = screen.getDisplayMatching(rect);
    return {
      ..._screen.workArea
    }
  }

  getWindowSize = () => {

    // todo: if dev maxmize window
    // else if exist last state window size then use
    // else set to default size (width: 1024, height: 728)

    const {
      width: maxWidth,
      height: maxHeight
    } = this.getMaxScreenSize();

    return {
      x: 0, y: 0,
      width: maxWidth,
      height: maxHeight
    }
  }

  installIpc = () => {
    const self = this;

    ipcMain.handle('scan folder', (event, args: any[]) => {

    });

    ipcMain.on('compare folder', async (event, args: any[]) => {
      // console.log('[new] args =', args);
      const arg = args[0] as CompareItem;
      const ret = await new CompareFolder(arg.uid).run(arg);
      // console.log('ret =', ret);
    });

    ipcMain.handle('compare file', (event, args: any[]) => {
      // console.log('[new] args =', args);
      const [ path_lhs, path_rhs ] = args;
      const cont_lhs: Buffer = fs.readFileSync(path_lhs);
      const cont_rhs: Buffer = fs.readFileSync(path_rhs);
      const diff = new Diff(cont_lhs.toString(), cont_rhs.toString(), { split: 'lines' });
      const changes = new DiffParser().parse(diff.normal_form());
      return changes.length;
    });

    ipcMain.on('menu enable', (event, args: any[]) => {
      // console.log('[menu enable] args =', args);

      const [ menus ] = args;
      // const applicationMenu = Menu.getApplicationMenu();
      // console.log('applicationMenu =', applicationMenu);

      for(let i = 0; i < menus.length; i++) {
        const find: MenuItem  = Menu.getApplicationMenu().getMenuItemById(menus[i].id);
        if(find) {
          find.enabled = menus[i].enable;
        }
      }

      /*
      applicationMenu = <ref *1> Menu {
        (array) items: [
          MenuItem {
            label: 'Label',
            submenu: [Menu],
            type: 'submenu',
            role: null,
            accelerator: null,
            icon: null,
            sublabel: '',
            toolTip: '',
            enabled: true,
            visible: true,
            checked: false,
            acceleratorWorksWhenHidden: true,
            registerAccelerator: true,
            commandId: 93,
            userAccelerator: [Getter],
            click: [Function (anonymous)],
            menu: [Circular *1]
          },
          ...
        ],
        (object) commandsMap: {
          'NN': MenuItem {
            label: 'Label',
            submenu: [Menu],
            type: 'submenu',
            role: null,
            accelerator: null,
            icon: null,
            sublabel: '',
            toolTip: '',
            enabled: true,
            visible: true,
            checked: false,
            acceleratorWorksWhenHidden: true,
            registerAccelerator: true,
            commandId: 93,
            userAccelerator: [Getter],
            click: [Function (anonymous)],
            menu: [Circular *1]
          },
          ...
        }
      }
      */

      // for(let i = 0; i < arg.length; i++) {}
    });

    /* ipcMain.on('handle title dblclick', (event, args: any[]) => {
      // console.log('[handle title dblclick, args =', args);
      const arg = args[0];
      if(this.browserWindow.isMaximized()) {
        this.browserWindow.unmaximize();
      } else {
        this.browserWindow.maximize();
      }
    }); */

    function helper(obj: BrowserWindow | NodeJS.Process, type: string, val: string) {
      if(obj[val]) {
        // console.log(typeof obj[val]);
        if(type == 'function')
          return obj[val]();
        else if(type == 'property')
          return obj[val];
      }
      return null;
    }

    ipcMain.handle('window get', (event, args: any[]) => {
      if(args.length > 1) {
        const [ type, value ] = args;
        return helper(this.browserWindow, type, value);
      }
      return null;
    });

    ipcMain.handle('process get', (event, args: any[]) => {
      if(args.length > 1) {
        const [ type, value ] = args;
        return helper(process, type, value);
      }
      return null;
    });

    ipcMain.on('window fn', (event, args: any[]) => {
      // const arg = args[0];
      const [ who, fn ] = args;
      // console.log(typeof this[who][fn]);

      if(this[who] && this[who][fn] && typeof this[who][fn] == 'function') {
        this[who][fn]();
      }
    });

    function createMenu(event: IpcMainEvent, onClick: string, items): Menu {
      const menu = new Menu();

      items.forEach(item => {
        let menuitem: MenuItem;

        // Separator
        if(item.type === 'separator') {
          menuitem = new MenuItem({
            type: item.type,
          });
        }

        // Sub Menu
        else if(Array.isArray(item.submenu)) {
          menuitem = new MenuItem({
            submenu: createMenu(event, onClick, item.submenu),
            label: item.label
          });
        }

        // Normal Menu Item
        else {
          menuitem = new MenuItem({
            label: item.label,
            type: item.type,
            accelerator: item.accelerator,
            checked: item.checked,
            enabled: item.enabled,
            visible: item.visible,
            click: (menuItem, win, contextmenuEvent) => event.sender.send(onClick, item.id, contextmenuEvent)
          });
        }

        menu.append(menuitem);
      });

      return menu;
    }

    ipcMain.on('contextmenu', (event, args: any[]) => {
      // (event, contextMenuId, items, onClick, options) => {
      const [ contextMenuId, items, onClick, options ] = args;

      const menu = createMenu(event, onClick, items);
      menu.popup({
        x: options ? options.x : undefined,
        y: options ? options.y : undefined,
        callback: () => {
          // console.log('menu popup callback is called ..');
          if(menu) {
            event.sender.send('contextmenu close', contextMenuId);
          }
        }
      });
    });

    ipcMain.handle('fs lstat', (event, args: any[]) => {
      const [ _path ] = args;
      const lstat = fs.lstatSync(_path);

      const isFile = lstat.isFile();
      const isDirectory = lstat.isDirectory();
      const isSymbolicLink = lstat.isSymbolicLink();
      const mtime = lstat.mtime;
      const size = lstat.size;

      return {
        path: _path.substring(0, _path.lastIndexOf(path.sep)),
        name: _path.substring(_path.lastIndexOf(path.sep)+1),
        isFile,
        isDirectory,
        isSymbolicLink,
        mtime,
        size
      }
    });

    ipcMain.handle('read file in fileview', async (event, args: any[]) => {
      const [ path_lhs, path_rhs, encoding = 'utf8' ] = args;
      const buf_lhs: Buffer = StringUtil.isEmpty(path_lhs) ? Buffer.from('') : fs.readFileSync(path_lhs);
      const buf_rhs: Buffer = StringUtil.isEmpty(path_rhs) ? Buffer.from('') : fs.readFileSync(path_rhs);

      const data_lhs = iconv.decode(buf_lhs, encoding);
      const data_rhs = iconv.decode(buf_rhs, encoding);

      // const decoder = new StringDecoder(encoding);
      // const data_lhs = decoder.write(buf_lhs);
      // const data_rhs = decoder.write(buf_rhs);

      return { data_lhs, data_rhs };
    });

    ipcMain.handle('read folder in input', async (event, args: any[]): Promise<DirentExt[]> => {
      const [ value, mode ] = args;
      const _path = value.substring(0, value.lastIndexOf(path.sep));
      const last = value.substring(value.lastIndexOf(path.sep)+1, value.length);
      let reads: DirentExt[] = await _readdirSyncWithStat(_path);
      reads = reads
          .filter((item) => item.name.startsWith(last))
          .filter((item) => mode === 'folder' ? item.isDirectory : true);
      return reads;
    });

    ipcMain.handle('read file', (event, args: any[]) => {
      const [ path ] = args;
      const buf: Buffer = StringUtil.isEmpty(path) ? Buffer.from('') : fs.readFileSync(path);
      return buf;
    });

    ipcMain.handle('menu get', (event, args: any[]) => {
      // return serialized menu n install handler

      function createItem(item: MenuItemConstructorOptions/* , processedItems: MenuItemConstructorOptions[] */): SerializableMenuItem {
        const serializableItem: SerializableMenuItem = {
          id: item.id,
          label: item.label,
          type: item.type,
          accelerator: item.accelerator,
          checked: item.checked,
          enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
          visible: typeof item.visible === 'boolean' ? item.visible : true,
          clickable: item.click ? true : false,
        }

        // Submenu
        if(Array.isArray(item.submenu)) {
          serializableItem.submenu = item.submenu.map(submenuItem => createItem(submenuItem));
        }

        return serializableItem;
      }

      const template = self.menubar.getTemplate();
      return template
        .filter(item => item.id !== 'application')
        .map(item => createItem(item));
    });

    ipcMain.handle('picker folder', async (event, args: any[]) => {
      const [ title, defaultPath ] = args;
      const options: OpenDialogOptions = {
        properties: ['openDirectory'],
        // title: 'Select a Folder', // Optional: customize the dialog title
        // defaultPath: '/path/to/initial/directory' // Optional: set initial directory
      };

      const result = await dialog.showOpenDialog(this.browserWindow, options);
      if(!result.canceled) {
        const selectedFolderPaths = result.filePaths;
        // Process the selected folder paths (e.g., send to Renderer process)
        return selectedFolderPaths;
      }
    });

    /**
     * @return:
     */
    ipcMain.handle('read folder', async (event, args: any[]): Promise<DirentExt[]> => {
      const [ path ]: string[] = args;
      let reads: DirentExt[] = await _readdirSyncWithStat(path);
      return reads;
    });

    /**
     * @return: {
     *   resultCode: string,
     *   resultMsg: string,
     *   resultData: {} or object
     * }
     */
    ipcMain.handle('copy file', (event, args: any[]): ResultMap => {

      const [ srcPath, dstPath, { overwrite = false } ] = args; // fullpath
      const resultMap = {
        resultCode: '9999',
        resultMsg: '처리중 오류가 발생하였습니다.',
        resultData: { srcPath, dstPath },
      };

      const srcDir = srcPath.substring(0, srcPath.lastIndexOf('/'));
      const srcFilename = srcPath.substring(srcPath.lastIndexOf('/')+1);
      const dstDir = dstPath.substring(0, dstPath.lastIndexOf('/'));
      const dstFilename = dstPath.substring(dstPath.lastIndexOf('/')+1);

      if(fs.existsSync(dstDir)) {
      } else {
        try {
          fs.mkdirSync(dstDir, { recursive: true });
        } catch(error) {
          console.log(error);
          return { ...resultMap, resultCode: '500', resultMsg: '폴더 생성중 오류가 발생하였습니다.' };
        }
      }

      if(fs.existsSync(dstPath) && !overwrite) {
        let resultData = {}, lstat;

        lstat = fs.lstatSync(srcPath);
        resultData = {
          ...resultData,
          src: {
            isFile: lstat.isFile(),
            isDirectory: lstat.isDirectory(),
            isSymbolicLink: lstat.isSymbolicLink(),
            mtime: lstat.mtime,
            size: lstat.size,
          }
        };

        lstat = fs.lstatSync(dstPath);
        resultData = {
          ...resultData,
          dst: {
            isFile: lstat.isFile(),
            isDirectory: lstat.isDirectory(),
            isSymbolicLink: lstat.isSymbolicLink(),
            mtime: lstat.mtime,
            size: lstat.size,
          }
        };

        return { ...resultMap, resultCode: '400', resultMsg: '동일한 파일이 존재합니다.',
          resultData
        };
      }

      try {
        // const read: Buffer = fs.readFileSync(srcPath);
        fs.copyFileSync(srcPath, dstPath); // writeFileSync(dstPath, read);
        return { ...resultMap, resultCode: '200', resultMsg: '정상적으로 처리되었습니다.' };
      } catch(error) {
        console.log(error);
        return { ...resultMap, resultCode: '500', resultMsg: '처리중 오류가 발생하였습니다.' };
      }
    });

    function getDb(): PotDb {
      let dir = path.join(app.getPath('userData'), 'potdb');
      if(!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      return new PotDb(dir);;
    }

    ipcMain.handle('config all', async (event, args: any[]) => {
      const db = getDb();
      const saved: ConfigsType = await db.dict.cfg.all();
      // console.log('saved =', saved);
      return { ...default_configs, ...saved};
    });

    ipcMain.handle('config get', (event, args: any[]) => {
      const db = getDb();
      const [ key ] = args;
      return db.dict.cfg.get(key, default_configs[key]);
    });

    ipcMain.handle('config set', async (event, args: any[]) => {
      const db = getDb();
      const [ key, val ] = args;
      await db.dict.cfg.set(key, val);
    });

    ipcMain.handle('config update', async (event, args: any[]) => {
      const db = getDb();
      const [ data ] = args;
      const old: ConfigsType = await db.dict.cfg.all();
      // console.log('old =', old);
      const _new = { ...old, ...data };
      // console.log('_new =', _new);
      const update = await db.dict.cfg.update(_new);
      // console.log('update =', update);
    });

    ipcMain.handle('save file', (event, args: any[]) => {
      const [ path, contents ] = args;
      fs.writeFileSync(path, contents);
    });

    ipcMain.handle('get package json', (event, args: any[]) => {
      const [] = args;
      const packageJsonPath = path.join(app.getAppPath(), 'package.json');
      try {
        const data = fs.readFileSync(packageJsonPath, 'utf8');
        const packageJson = JSON.parse(data);
        console.log(packageJson.version);
        return packageJson;
      } catch(err) {
        console.error("파일을 읽는 중 오류가 발생했습니다:", err);
      }
      return null;
    });
  }

  createWindow = async () => {
    /* if(this.isDebug) {
      await this.installExtensions();
    } */

    const RESOURCES_PATH = app.isPackaged
      ? path.join(process.resourcesPath, 'assets')
      : path.join(__dirname, '../../assets');

    const getAssetPath = (...paths: string[]): string => {
      return path.join(RESOURCES_PATH, ...paths);
    };

    const { x, y, width, height } = this.getWindowSize();

    const MENUBAR_HEIGHT = 31;
    const MACOS_TRAFFIC_LIGHTS_HEIGHT = 16;

    ///* index
    this.browserWindow = new BrowserWindow({
      // show: false,
      // width: 1024, height: 728,
      titleBarStyle: 'hidden',
      titleBarOverlay: process.platform === 'darwin',
      trafficLightPosition: {
        x: 20,
        y: (MENUBAR_HEIGHT - MACOS_TRAFFIC_LIGHTS_HEIGHT) / 2,
      },

      x, y, width, height,
      minWidth: 800,
      minHeight: 600,

      icon: getAssetPath('icon.png'),
      webPreferences: {
        // devTools: false,
        preload: app.isPackaged
          ? path.join(__dirname, 'preload.js')
          : path.join(__dirname, '../../.erb/dll/preload.js'),
      },
    });
    this.browserWindow.loadURL(resolveHtmlPath('index.html'));
    //*/

    /* preferences
    this.browserWindow = new BrowserWindow({
      // parent: self.browserWindow, modal: false, show: false,
      // titleBarStyle: 'hidden',
      titleBarStyle: 'default',
      title: 'Preferences',
      // x, y, width, height,
      width: 674+250, height: 676,
      minWidth: 674, minHeight: 676,

      webPreferences: {
        // devTools: false,
        preload: app.isPackaged
          ? path.join(__dirname, 'preload.js')
          : path.join(__dirname, '../../.erb/dll/preload.js'),
      },
    });
    this.browserWindow.loadURL(resolveHtmlPath('preferences.html'));
    //*/

    this.installIpc();

    this.browserWindow.on('ready-to-show', () => {
      if(!this.browserWindow) {
        throw new Error('"mainWindow" is not defined');
      }
      if(process.env.START_MINIMIZED) {
        this.browserWindow.minimize();
      } else {
        this.browserWindow.show();
      }

      // if(process.env.NODE_ENV === 'development')
      //   this.browserWindow.webContents.openDevTools();
    });

    this.browserWindow.on('closed', () => {
      this.browserWindow = null;
    });

    this.browserWindow.on('maximize', () => {
      this.browserWindow.webContents.send('window state changed', { isMaximized: true });
    });

    this.browserWindow.on('unmaximize', () => {
      this.browserWindow.webContents.send('window state changed', { isMaximized: false });
    });

    // const menuBuilder = new MenuBuilder(this.browserWindow);
    // menuBuilder.buildMenu();

    const menubar = this.menubar = new Menubar(this.browserWindow);
    menubar.install();

    // Open urls in the user's browser
    this.browserWindow.webContents.setWindowOpenHandler((edata) => {
      shell.openExternal(edata.url);
      return { action: 'deny' };
    });

    // Remove this if your app does not use auto updates
    // eslint-disable-next-line
    new AppUpdater();
  }

  preferenceClickHandler(item, focusedWindow): void {
    if(this.preferences && !this.preferences.isDestroyed()) {
      this.preferences.show();
    } else {
      const preferences = this.preferences = new BrowserWindow({
        parent: this.browserWindow, modal: false, show: false,
        // titleBarStyle: 'hidden',
        titleBarStyle: 'default',
        title: 'Preferences',
        // x, y, width, height,
        width: 674+250, height: 676,
        minWidth: 674, minHeight: 676,

        webPreferences: {
          // devTools: false,
          preload: app.isPackaged
            ? path.join(__dirname, 'preload.js')
            : path.join(__dirname, '../../.erb/dll/preload.js'),
        },
      });
      preferences.loadURL(resolveHtmlPath('preferences.html'));
      // self.setupDevelopmentEnvironment(preferences);
      preferences.once('ready-to-show', () => {
        // preferences.webContents.openDevTools({activate: false, mode: 'right'});
        preferences.show();
      });
    }
  }

  send(channel: Channels, ...args: any[]): void {
    if(this.browserWindow) {
      if(this.browserWindow.isDestroyed() || this.browserWindow.webContents.isDestroyed()) {
        console.log(`Sending IPC message to channel '${channel}' for window that is destroyed`);
        return;
      }

      try {
        this.browserWindow.webContents.send(channel, ...args);
      } catch(error) {
        // console.log(`Error sending IPC message to channel '${channel}' of window ${this._id}: ${toErrorMessage(error)}`);
      }
    }
  }

}

/**
 * Add event listeners...
 */

app?.on('window-all-closed', () => {
  // Respect the OSX convention of having the application in memory even
  // after all windows have been closed
  if(process.platform !== 'darwin') {
    app.quit();
  }
});

export const mainWindow = new MainWindow();

app
  ?.whenReady()
  .then(() => {
    // 개발 모드는 node_modules의 Electron.app을 그대로 실행하므로 Dock에 Electron 기본 아이콘이 나온다.
    // 패키징한 앱과 같은 아이콘이 보이도록 바꿔 둔다. (패키징한 앱은 icon.icns를 쓴다)
    if (process.platform === 'darwin' && !app.isPackaged) {
      app.dock?.setIcon(path.join(__dirname, '../../assets/icon-mac.png'));
    }

    mainWindow.createWindow();
    app.on('activate', () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      // TODO: if(mainWindow === null) mainWindow.createWindow();
    });
  })
  .catch(console.log);
