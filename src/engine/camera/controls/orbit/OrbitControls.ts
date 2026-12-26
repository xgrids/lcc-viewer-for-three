/**
 * Modified version of the three.js OrbitControls (MIT, license in THIRD-PARTY-NOTICES.md).
 * Device detection comes from engine/platform; there is no landscape-simulation transform (this project does not simulate landscape orientation).
 */
import {
    Controls,
    MOUSE,
    Quaternion,
    Spherical,
    TOUCH,
    Vector2,
    Vector3,
    Plane,
    Ray,
    MathUtils,
    Camera,
    OrthographicCamera,
    PerspectiveCamera,
    Matrix4
} from 'three';
import type { IOrbitControlsEventMap } from './OrbitControlsTypes';
import { isMobile } from '../../../platform';

// OrbitControls performs orbiting, dollying (zooming), and panning.
// Unlike TrackballControls, it maintains the "up" direction object.up (+Y by default).
//
//    Orbit - left mouse / touch: one-finger move
//    Zoom - middle mouse, or mousewheel / touch: two-finger spread or squish
//    Pan - right mouse, or left mouse + ctrl/meta/shiftKey, or arrow keys / touch: two-finger move

const _changeEvent = { type: 'change' } as const;
const _startEvent = { type: 'start' } as const;
const _endEvent = { type: 'end' } as const;
const _ray = new Ray();
const _plane = new Plane();
const _TILT_LIMIT = Math.cos(70 * MathUtils.DEG2RAD);

const _v = new Vector3();
const _twoPI = 2 * Math.PI;

const _STATE = {
    NONE: -1,
    ROTATE: 0,
    DOLLY: 1,
    PAN: 2,
    TOUCH_ROTATE: 3,
    TOUCH_PAN: 4,
    TOUCH_DOLLY_PAN: 5,
    TOUCH_DOLLY_ROTATE: 6
};
const _EPS = 0.000001;

interface MouseParam {
    pageX: number;
    pageY: number;
}
interface PointerParam extends MouseParam {
    pointerId: number;
    /** Marks coordinates as already transformed, so _getTouchPageXY skips transforming them again */
    _isTransformed?: boolean;
}
class OrbitControls extends Controls<IOrbitControlsEventMap> {
    state: number;
    declare enabled: boolean;
    target: Vector3;
    cursor: Vector3;
    minDistance: number;
    maxDistance: number;
    minZoom: number;
    maxZoom: number;
    minTargetRadius: number;
    maxTargetRadius: number;
    minPolarAngle: number;
    maxPolarAngle: number;
    minAzimuthAngle: number;
    maxAzimuthAngle: number;
    enableDamping: boolean;
    dampingFactor: number;
    enableZoom: boolean;
    zoomSpeed: number;
    enableRotate: boolean;
    rotateSpeed: number;
    keyRotateSpeed: number;
    enablePan: boolean;
    panSpeed: number;
    screenSpacePanning: boolean;
    keyPanSpeed: number;
    zoomToCursor: boolean;
    autoRotate: boolean;
    autoRotateSpeed: number;
    keys: { LEFT: string; UP: string; RIGHT: string; BOTTOM: string };
    mouseButtons: { LEFT: number; MIDDLE: number; RIGHT: number };
    touches: { ONE: number; TWO: number };
    target0: Vector3;
    position0: Vector3;
    zoom0: number;
    _domElementKeyEvents: HTMLElement | null;
    _lastPosition: Vector3;
    _lastQuaternion: Quaternion;
    _lastTargetPosition: Vector3;
    _quat: Quaternion;
    _quatInverse: Quaternion;
    _spherical: Spherical;
    _sphericalDelta: Spherical;
    /**
     * Persistent azimuth (theta). The source of truth in the angle-first model: rotation deltas are added directly to this field
     * instead of extracting it from the position−target offset every frame (which jitters in direction and has near-zero arc length at small distances).
     */
    _persistTheta: number;
    /** Persistent polar angle (phi), same idea as {@link _persistTheta}. */
    _persistPhi: number;
    /** Target value at the last angle sync, used to detect external target changes and trigger re-deriving the angles. */
    _lastSyncTarget: Vector3;
    _scale: number;
    _panOffset: Vector3;
    _rotateStart: Vector2;
    _rotateEnd: Vector2;
    _rotateDelta: Vector2;
    _panStart: Vector2;
    _panEnd: Vector2;
    _panDelta: Vector2;
    _dollyStart: Vector2;
    _dollyEnd: Vector2;
    _dollyDelta: Vector2;
    _dollyDirection: Vector3;
    _mouse: Vector2;
    _performCursorZoom: boolean;
    _pointers: number[];
    _pointerPositions: { [key: string]: Vector2 };
    _controlActive: boolean;
    isMobile: boolean;
    declare object: Camera;
    declare domElement: HTMLElement;
    constructor(object: Camera, domElement: HTMLElement) {
        super(object, domElement);

        this.state = _STATE.NONE;

        // Set to false to disable this control
        this.enabled = true;

        // "target" sets the location of focus, where the object orbits around
        this.target = new Vector3();

        // Sets the 3D cursor (similar to Blender), from which the maxTargetRadius takes effect
        this.cursor = new Vector3();

        // How far you can dolly in and out ( PerspectiveCamera only )
        this.minDistance = 0;
        this.maxDistance = Infinity;

        // How far you can zoom in and out ( OrthographicCamera only )
        this.minZoom = 0;
        this.maxZoom = Infinity;

        // Limit camera target within a spherical area around the cursor
        this.minTargetRadius = 0;
        this.maxTargetRadius = Infinity;

        // How far you can orbit vertically, upper and lower limits.
        // Range is 0 to Math.PI radians.
        this.minPolarAngle = 0; // radians
        this.maxPolarAngle = Math.PI; // radians

        // How far you can orbit horizontally, upper and lower limits.
        // If set, the interval [ min, max ] must be a sub-interval of [ - 2 PI, 2 PI ], with ( max - min < 2 PI )
        this.minAzimuthAngle = -Infinity; // radians
        this.maxAzimuthAngle = Infinity; // radians

        // Set to true to enable damping (inertia)
        // If damping is enabled, you must call controls.update() in your animation loop
        this.enableDamping = false;
        this.dampingFactor = 0.05;

        // This option actually enables dollying in and out; left as "zoom" for backwards compatibility.
        // Set to false to disable zooming
        this.enableZoom = true;
        this.zoomSpeed = 1.0;

        // Set to false to disable rotating
        this.enableRotate = true;
        this.rotateSpeed = 1.0;
        this.keyRotateSpeed = 1.0;

        // Set to false to disable panning
        this.enablePan = true;
        this.panSpeed = 1.0;
        this.screenSpacePanning = true; // if false, pan orthogonal to world-space direction camera.up
        this.keyPanSpeed = 7.0; // pixels moved per arrow key push
        this.zoomToCursor = false;

        // Set to true to automatically rotate around the target
        // If auto-rotate is enabled, you must call controls.update() in your animation loop
        this.autoRotate = false;
        this.autoRotateSpeed = 2.0; // 30 seconds per orbit when fps is 60

        // The four arrow keys
        this.keys = { LEFT: 'ArrowLeft', UP: 'ArrowUp', RIGHT: 'ArrowRight', BOTTOM: 'ArrowDown' };

        // Mouse buttons
        this.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };

        // Touch fingers
        this.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };

        // for reset
        this.target0 = this.target.clone();
        this.position0 = this.object.position.clone();
        //@ts-ignore
        this.zoom0 = this.object.zoom;

        // the target DOM element for key events
        this._domElementKeyEvents = null;

        // internals

        this._lastPosition = new Vector3();
        this._lastQuaternion = new Quaternion();
        this._lastTargetPosition = new Vector3();

        // so camera.up is the orbit axis
        this._quat = new Quaternion().setFromUnitVectors(object.up, new Vector3(0, 1, 0));
        this._quatInverse = this._quat.clone().invert();

        // current position in spherical coordinates
        this._spherical = new Spherical();
        this._sphericalDelta = new Spherical();

        // Persistent angle initialization: the target-change detection in the first update() syncs the real values from the camera pose
        this._persistTheta = 0;
        this._persistPhi = Math.PI / 2;
        this._lastSyncTarget = new Vector3(Infinity, Infinity, Infinity);

        this._scale = 1;
        this._panOffset = new Vector3();

        this._rotateStart = new Vector2();
        this._rotateEnd = new Vector2();
        this._rotateDelta = new Vector2();

        this._panStart = new Vector2();
        this._panEnd = new Vector2();
        this._panDelta = new Vector2();

        this._dollyStart = new Vector2();
        this._dollyEnd = new Vector2();
        this._dollyDelta = new Vector2();

        this._dollyDirection = new Vector3();
        this._mouse = new Vector2();
        this._performCursorZoom = false;

        this._pointers = [];
        this._pointerPositions = {};

        this._controlActive = false;

        this.isMobile = isMobile();

        if (this.domElement !== null) {
            this.connect();
        }

        this.update();
    }

    // event listeners
    _onPointerMove = (event: PointerEvent) => {
        if (this.enabled === false) return;

        if (event.pointerType === 'touch') {
            this._onTouchMove(event);
        } else {
            this._onMouseMove(event);
        }
    };

    _onPointerDown = (event: PointerEvent) => {
        if (this.enabled === false) return;

        // Only handle clicks on the canvas, so events of UI elements such as the toolbar are not hijacked
        if (!(event.target instanceof HTMLCanvasElement)) return;

        // Subclasses can yield this press to scene interaction
        if (this._shouldIgnorePointerDown(event)) return;

        if (this._pointers.length === 0) {
            // Capture on the canvas, not the container: mouse events are dispatched to the capture target, so capturing on the container would stop the canvas from receiving mousemove/mouseup
            event.target.setPointerCapture(event.pointerId);

            this.domElement.addEventListener('pointermove', this._onPointerMove);
            this.domElement.addEventListener('pointerup', this._onPointerUp);
        }

        if (this._isTrackingPointer(event)) return;

        this._addPointer(event);

        if (event.pointerType === 'touch') {
            this._onTouchStart(event);
        } else {
            this._onMouseDown(event);
        }
    };

    _onPointerUp = (event: PointerEvent) => {
        this._removePointer(event);

        switch (this._pointers.length) {
            case 0:
                // While captured, target is the capturing canvas
                (event.target as Element).releasePointerCapture(event.pointerId);

                this.domElement.removeEventListener('pointermove', this._onPointerMove);
                this.domElement.removeEventListener('pointerup', this._onPointerUp);

                this.dispatchEvent(_endEvent);

                this.state = _STATE.NONE;

                break;

            case 1:
                const pointerId = this._pointers[0];
                const position = this._pointerPositions[pointerId];

                // minimal placeholder event - allows state correction on pointer-up
                // The coordinates in position have already gone through _trackPointer → _getTouchPageXY,
                // so mark _isTransformed to keep _onTouchStart from transforming them again and producing wrong coordinates
                this._onTouchStart({ pointerId: pointerId, pageX: position.x, pageY: position.y, _isTransformed: true });

                break;
        }
    };

    /** Whether to yield this press (no rotate/pan, no pointer capture); does not yield by default */
    _shouldIgnorePointerDown(_event: PointerEvent): boolean {
        return false;
    }

    _onContextMenu = (event: MouseEvent) => {
        if (this.enabled === false) return;

        event.preventDefault();
    };
    _onMouseWheel = (event: WheelEvent) => {
        if (this.enabled === false || this.enableZoom === false || this.state !== _STATE.NONE) return;

        event.preventDefault();

        this.dispatchEvent({ ..._startEvent, wheel: true });

        this._handleMouseWheel(this._customWheelEvent(event));

        this.dispatchEvent({ ..._endEvent, wheel: true });
    };
    _onKeyDown = (event: KeyboardEvent) => {
        if (this.enabled === false) return;

        this._handleKeyDown(event);
    };
    _onTouchStart = (event: PointerParam) => {
        this._trackPointer(event);

        switch (this._pointers.length) {
            case 1:
                switch (this.touches.ONE) {
                    case TOUCH.ROTATE:
                        if (this.enableRotate === false) return;

                        this._handleTouchStartRotate(event);

                        this.state = _STATE.TOUCH_ROTATE;

                        break;

                    case TOUCH.PAN:
                        if (this.enablePan === false) return;

                        this._handleTouchStartPan(event);

                        this.state = _STATE.TOUCH_PAN;

                        break;

                    default:
                        this.state = _STATE.NONE;
                }

                break;

            case 2:
                switch (this.touches.TWO) {
                    case TOUCH.DOLLY_PAN:
                        if (this.enableZoom === false && this.enablePan === false) return;

                        this._handleTouchStartDollyPan(event);

                        this.state = _STATE.TOUCH_DOLLY_PAN;

                        break;

                    case TOUCH.DOLLY_ROTATE:
                        if (this.enableZoom === false && this.enableRotate === false) return;

                        this._handleTouchStartDollyRotate(event);

                        this.state = _STATE.TOUCH_DOLLY_ROTATE;

                        break;

                    default:
                        this.state = _STATE.NONE;
                }

                break;

            default:
                this.state = _STATE.NONE;
        }

        if (this.state !== _STATE.NONE) {
            this.dispatchEvent(_startEvent);
        }
    };
    _onTouchMove = (event: PointerParam) => {
        this._trackPointer(event);

        switch (this.state) {
            case _STATE.TOUCH_ROTATE:
                if (this.enableRotate === false) return;

                this._handleTouchMoveRotate(event);

                this.update();

                break;

            case _STATE.TOUCH_PAN:
                if (this.enablePan === false) return;

                this._handleTouchMovePan(event);

                this.update();

                break;

            case _STATE.TOUCH_DOLLY_PAN:
                if (this.enableZoom === false && this.enablePan === false) return;

                this._handleTouchMoveDollyPan(event);

                this.update();

                break;

            case _STATE.TOUCH_DOLLY_ROTATE:
                if (this.enableZoom === false && this.enableRotate === false) return;

                this._handleTouchMoveDollyRotate(event);

                this.update();

                break;

            default:
                this.state = _STATE.NONE;
        }
    };
    _onMouseDown = (event: MouseEvent) => {
        let mouseAction;

        switch (event.button) {
            case 0:
                mouseAction = this.mouseButtons.LEFT;
                break;

            case 1:
                mouseAction = this.mouseButtons.MIDDLE;
                break;

            case 2:
                mouseAction = this.mouseButtons.RIGHT;
                break;

            default:
                mouseAction = -1;
        }

        switch (mouseAction) {
            case MOUSE.DOLLY:
                if (this.enableZoom === false) return;

                this._handleMouseDownDolly(event);

                this.state = _STATE.DOLLY;

                break;

            case MOUSE.ROTATE:
                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                    if (this.enablePan === false) return;

                    this._handleMouseDownPan(event);

                    this.state = _STATE.PAN;
                } else {
                    if (this.enableRotate === false) return;

                    this._handleMouseDownRotate(event);

                    this.state = _STATE.ROTATE;
                }

                break;

            case MOUSE.PAN:
                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                    if (this.enableRotate === false) return;

                    this._handleMouseDownRotate(event);

                    this.state = _STATE.ROTATE;
                } else {
                    if (this.enablePan === false) return;

                    this._handleMouseDownPan(event);

                    this.state = _STATE.PAN;
                }

                break;

            default:
                this.state = _STATE.NONE;
        }

        if (this.state !== _STATE.NONE) {
            this.dispatchEvent(_startEvent);
        }
    };
    _onMouseMove = (event: MouseEvent) => {
        switch (this.state) {
            case _STATE.ROTATE:
                if (this.enableRotate === false) return;

                this._handleMouseMoveRotate(event);

                break;

            case _STATE.DOLLY:
                if (this.enableZoom === false) return;

                this._handleMouseMoveDolly(event);

                break;

            case _STATE.PAN:
                if (this.enablePan === false) return;

                this._handleMouseMovePan(event);

                break;
        }
    };
    _interceptControlDown = (event: KeyboardEvent) => {
        if (event.key === 'Control') {
            this._controlActive = true;

            const document = this.domElement.getRootNode(); // offscreen canvas compatibility

            //@ts-ignore
            document.addEventListener('keyup', this._interceptControlUp, {
                passive: true,
                capture: true
            });
        }
    };
    _interceptControlUp = (event: KeyboardEvent) => {
        if (event.key === 'Control') {
            this._controlActive = false;

            const document = this.domElement.getRootNode(); // offscreen canvas compatibility

            //@ts-ignore
            document.removeEventListener('keyup', this._interceptControlUp, {
                //@ts-ignore
                passive: true,
                capture: true
            });
        }
    };

    connect() {
        if (!this.domElement) return;
        this.domElement.addEventListener('pointerdown', this._onPointerDown);
        this.domElement.addEventListener('pointercancel', this._onPointerUp);

        this.domElement.addEventListener('contextmenu', this._onContextMenu);
        this.domElement.addEventListener('wheel', this._onMouseWheel, { passive: false });

        const document = this.domElement.getRootNode(); // offscreen canvas compatibility
        //@ts-ignore
        document.addEventListener('keydown', this._interceptControlDown, {
            passive: true,
            capture: true
        });

        this.domElement.style.touchAction = 'none'; // disable touch scroll
    }

    disconnect() {
        if (!this.domElement) return;
        this.domElement.removeEventListener('pointerdown', this._onPointerDown);
        this.domElement.removeEventListener('pointermove', this._onPointerMove);
        this.domElement.removeEventListener('pointerup', this._onPointerUp);
        this.domElement.removeEventListener('pointercancel', this._onPointerUp);

        this.domElement.removeEventListener('wheel', this._onMouseWheel);
        this.domElement.removeEventListener('contextmenu', this._onContextMenu);

        this.stopListenToKeyEvents();

        const document = this.domElement.getRootNode(); // offscreen canvas compatibility
        //@ts-ignore
        document.removeEventListener('keydown', this._interceptControlDown, { capture: true });

        this.domElement.style.touchAction = 'auto';
    }

    dispose() {
        this.disconnect();
    }

    getPolarAngle() {
        return this._spherical.phi;
    }

    getAzimuthalAngle() {
        return this._spherical.theta;
    }

    getDistance() {
        return this.object.position.distanceTo(this.target);
    }

    listenToKeyEvents(domElement: HTMLElement) {
        domElement.addEventListener('keydown', this._onKeyDown);
        this._domElementKeyEvents = domElement;
    }

    stopListenToKeyEvents() {
        if (this._domElementKeyEvents !== null) {
            this._domElementKeyEvents.removeEventListener('keydown', this._onKeyDown);
            this._domElementKeyEvents = null;
        }
    }

    saveState() {
        this.target0.copy(this.target);
        this.position0.copy(this.object.position);
        //@ts-ignore
        this.zoom0 = this.object.zoom;
    }

    reset() {
        this.target.copy(this.target0);
        this.object.position.copy(this.position0);
        //@ts-ignore
        this.object.zoom = this.zoom0;

        //@ts-ignore
        this.object.updateProjectionMatrix();
        this.dispatchEvent(_changeEvent);

        this.update();

        this.state = _STATE.NONE;
    }

    /**
     * Clears all input and automatic motion not yet consumed by update.
     *
     * Must be called after the camera is restored externally; otherwise cursor zoom, damping or auto-rotate will overwrite the camera again in the next frame.
     */
    resetInput() {
        this._sphericalDelta.set(0, 0, 0);
        this._panOffset.set(0, 0, 0);
        this._scale = 1;
        this._performCursorZoom = false;
        this._dollyDirection.set(0, 0, 0);
        this._mouse.set(0, 0);
        this._pointers.length = 0;
        this._pointerPositions = {};
        this.state = _STATE.NONE;
        this._controlActive = false;
        this._rotateStart.set(0, 0);
        this._rotateEnd.set(0, 0);
        this._rotateDelta.set(0, 0);
        this._panStart.set(0, 0);
        this._panEnd.set(0, 0);
        this._panDelta.set(0, 0);
        this._dollyStart.set(0, 0);
        this._dollyEnd.set(0, 0);
        this._dollyDelta.set(0, 0);
        this.autoRotate = false;
    }

    /**
     * Re-derives the persistent angles (theta / phi) from the current position / target and syncs _lastSyncTarget.
     *
     * Call after the camera pose is set directly from outside (setCameraView / restoreFromCamera)
     * so the persistent angles match the new view direction and do not get out of sync with the pose before the next update.
     */
    protected _syncAnglesFromPosition() {
        _v.copy(this.object.position).sub(this.target);
        _v.applyQuaternion(this._quat);
        if (_v.lengthSq() > _EPS * _EPS) {
            this._spherical.setFromVector3(_v);
            this._persistTheta = this._spherical.theta;
            this._persistPhi = this._spherical.phi;
        }
        this._lastSyncTarget.copy(this.target);
    }

    update(deltaTime?: number) {
        const position = this.object.position;

        // ── Angle-first model ──
        // Instead of extracting spherical angles from the position − target offset every frame (at small distances the direction jitters and the arc length goes to zero,
        // so rotation does not follow the finger), keep persistent theta / phi, add rotation deltas directly to the angles, then recompute the position from angles + distance.

        _v.copy(position).sub(this.target);
        _v.applyQuaternion(this._quat);
        const currentDistance = _v.length();

        // When the target is changed externally (double-click recentering animation, setCameraView, etc.), re-derive the persistent angles from the current offset
        // to keep the "camera stays put, view follows the target" behavior; pan / zoom do not change the target direction and need no re-derivation.
        // When the camera position is overwritten externally (ViewHelper, camera animation, etc.), re-derive too; otherwise the old angles would pull it back.
        const moved = this._lastPosition.distanceToSquared(position) > _EPS;
        if (moved || !this._lastSyncTarget.equals(this.target)) {
            if (currentDistance > _EPS) {
                this._spherical.setFromVector3(_v);
                this._persistTheta = this._spherical.theta;
                this._persistPhi = this._spherical.phi;
            }
            this._lastSyncTarget.copy(this.target);
        }

        if (this.autoRotate && this.state === _STATE.NONE) {
            this._rotateLeft(this._getAutoRotationAngle(deltaTime));
        }

        // Rotation deltas are added to the persistent angles (replacing the original this._spherical.theta/phi += delta spherical path)
        if (this.enableDamping) {
            this._persistTheta += this._sphericalDelta.theta * this.dampingFactor;
            this._persistPhi += this._sphericalDelta.phi * this.dampingFactor;
        } else {
            this._persistTheta += this._sphericalDelta.theta;
            this._persistPhi += this._sphericalDelta.phi;
        }

        // restrict theta to be between desired limits

        let min = this.minAzimuthAngle;
        let max = this.maxAzimuthAngle;

        if (isFinite(min) && isFinite(max)) {
            if (min < -Math.PI) min += _twoPI;
            else if (min > Math.PI) min -= _twoPI;

            if (max < -Math.PI) max += _twoPI;
            else if (max > Math.PI) max -= _twoPI;

            if (min <= max) {
                this._persistTheta = Math.max(min, Math.min(max, this._persistTheta));
            } else {
                this._persistTheta = this._persistTheta > (min + max) / 2 ? Math.max(min, this._persistTheta) : Math.min(max, this._persistTheta);
            }
        }

        // restrict phi to be between desired limits
        this._persistPhi = Math.max(this.minPolarAngle, Math.min(this.maxPolarAngle, this._persistPhi));

        // Build spherical coordinates from the persistent angles + current distance (makeSafe keeps the polar angle in a safe range)
        this._spherical.set(currentDistance, this._persistPhi, this._persistTheta);
        this._spherical.makeSafe();

        // move target to panned location

        if (this.enableDamping === true) {
            this.target.addScaledVector(this._panOffset, this.dampingFactor);
        } else {
            this.target.add(this._panOffset);
        }

        // Limit the target distance from the cursor to create a sphere around the center of interest
        this.target.sub(this.cursor);
        this.target.clampLength(this.minTargetRadius, this.maxTargetRadius);
        this.target.add(this.cursor);

        let zoomChanged = false;
        // adjust the camera position based on zoom only if we're not zooming to the cursor or if it's an ortho camera
        // we adjust zoom later in these cases
        //@ts-ignore
        if ((this.zoomToCursor && this._performCursorZoom) || this.object.isOrthographicCamera) {
            this._spherical.radius = this._clampDistance(this._spherical.radius);
        } else {
            const prevRadius = this._spherical.radius;
            this._spherical.radius = this._clampDistance(this._spherical.radius * this._scale);
            zoomChanged = prevRadius != this._spherical.radius;
        }

        _v.setFromSpherical(this._spherical);

        // rotate offset back to "camera-up-vector-is-up" space
        _v.applyQuaternion(this._quatInverse);

        position.copy(this.target).add(_v);

        this.object.lookAt(this.target);

        if (this.enableDamping === true) {
            this._sphericalDelta.theta *= 1 - this.dampingFactor;
            this._sphericalDelta.phi *= 1 - this.dampingFactor;

            this._panOffset.multiplyScalar(1 - this.dampingFactor);
        } else {
            this._sphericalDelta.set(0, 0, 0);

            this._panOffset.set(0, 0, 0);
        }

        // adjust camera position
        if (this.zoomToCursor && this._performCursorZoom) {
            let newRadius = null;
            //@ts-ignore
            if (this.object.isPerspectiveCamera) {
                // move the camera down the pointer ray
                // this method avoids floating point error
                const prevRadius = _v.length();
                newRadius = this._clampDistance(prevRadius * this._scale);

                const radiusDelta = prevRadius - newRadius;
                this.object.position.addScaledVector(this._dollyDirection, radiusDelta);
                this.object.updateMatrixWorld();

                zoomChanged = !!radiusDelta;
                //@ts-ignore
            } else if (this.object.isOrthographicCamera) {
                const object = this.object as OrthographicCamera;
                // adjust the ortho camera position based on zoom changes
                const mouseBefore = new Vector3(this._mouse.x, this._mouse.y, 0);
                mouseBefore.unproject(object);

                const prevZoom = object.zoom;
                object.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, object.zoom / this._scale));
                object.updateProjectionMatrix();

                zoomChanged = prevZoom !== object.zoom;

                const mouseAfter = new Vector3(this._mouse.x, this._mouse.y, 0);
                mouseAfter.unproject(object);

                object.position.sub(mouseAfter).add(mouseBefore);
                object.updateMatrixWorld();

                newRadius = _v.length();
            } else {
                console.warn('WARNING: OrbitControls.js encountered an unknown camera type - zoom to cursor disabled.');
                this.zoomToCursor = false;
            }

            // handle the placement of the target
            if (newRadius !== null) {
                if (this.screenSpacePanning) {
                    // position the orbit target in front of the new camera position
                    this.target.set(0, 0, -1).transformDirection(this.object.matrix).multiplyScalar(newRadius).add(this.object.position);
                } else {
                    // get the ray and translation plane to compute target
                    _ray.origin.copy(this.object.position);
                    _ray.direction.set(0, 0, -1).transformDirection(this.object.matrix);

                    // if the camera is 20 degrees above the horizon then don't adjust the focus target to avoid
                    // extremely large values
                    if (Math.abs(this.object.up.dot(_ray.direction)) < _TILT_LIMIT) {
                        this.object.lookAt(this.target);
                    } else {
                        _plane.setFromNormalAndCoplanarPoint(this.object.up, this.target);
                        _ray.intersectPlane(_plane, this.target);
                    }
                }
            }
            //@ts-ignore
        } else if (this.object.isOrthographicCamera) {
            const object = this.object as OrthographicCamera;
            const prevZoom = object.zoom;
            object.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, object.zoom / this._scale));

            if (prevZoom !== object.zoom) {
                object.updateProjectionMatrix();
                zoomChanged = true;
            }
        }

        this._scale = 1;
        this._performCursorZoom = false;

        // Record this frame's target (after pan / zoomToCursor changes) to detect external changes next frame
        this._lastSyncTarget.copy(this.target);

        // update condition is:
        // min(camera displacement, camera rotation in radians)^2 > EPS
        // using small-angle approximation cos(x/2) = 1 - x^2 / 8

        if (
            zoomChanged ||
            this._lastPosition.distanceToSquared(this.object.position) > _EPS ||
            8 * (1 - this._lastQuaternion.dot(this.object.quaternion)) > _EPS ||
            this._lastTargetPosition.distanceToSquared(this.target) > _EPS
        ) {
            this.dispatchEvent(_changeEvent);

            this._lastPosition.copy(this.object.position);
            this._lastQuaternion.copy(this.object.quaternion);
            this._lastTargetPosition.copy(this.target);

            return true;
        }

        return false;
    }

    get clientHeight() {
        return this.domElement.clientHeight;
    }

    _getAutoRotationAngle(deltaTime?: number) {
        if (deltaTime !== undefined) {
            return (_twoPI / 60) * this.autoRotateSpeed * deltaTime;
        } else {
            return (_twoPI / 60 / 60) * this.autoRotateSpeed;
        }
    }

    _getZoomScale(delta: number) {
        const normalizedDelta = Math.abs(delta * 0.01);
        return Math.pow(0.95, this.zoomSpeed * normalizedDelta);
    }

    _rotateLeft(angle: number) {
        this._sphericalDelta.theta -= angle;
    }

    _rotateUp(angle: number) {
        this._sphericalDelta.phi -= angle;
    }

    _panLeft(distance: number, objectMatrix: Matrix4) {
        _v.setFromMatrixColumn(objectMatrix, 0); // get X column of objectMatrix
        _v.multiplyScalar(-distance);

        this._panOffset.add(_v);
    }

    _panUp(distance: number, objectMatrix: Matrix4) {
        if (this.screenSpacePanning === true) {
            _v.setFromMatrixColumn(objectMatrix, 1);
        } else {
            _v.setFromMatrixColumn(objectMatrix, 0);
            _v.crossVectors(this.object.up, _v);
        }

        _v.multiplyScalar(distance);

        this._panOffset.add(_v);
    }

    // deltaX and deltaY are in pixels; right and down are positive
    _pan(deltaX: number, deltaY: number) {
        const element = this.domElement;
        if (!element) return;

        if ((this.object as any).isPerspectiveCamera) {
            // AS_ANY_REASON: framework-workaround - the Three.js Camera base class has no isPerspectiveCamera discriminator
            // perspective
            const object = this.object as PerspectiveCamera;
            const position = object.position;
            _v.copy(position).sub(this.target);
            let targetDistance = _v.length();

            // half of the fov is center to top of screen
            targetDistance *= Math.tan(((object.fov / 2) * Math.PI) / 180.0);

            // we use only clientHeight here so aspect ratio does not distort speed
            this._panLeft((2 * deltaX * targetDistance) / element.clientHeight, object.matrix);
            this._panUp((2 * deltaY * targetDistance) / element.clientHeight, object.matrix);
        } else if ((this.object as any).isOrthographicCamera) {
            // AS_ANY_REASON: framework-workaround - the Three.js Camera base class has no isOrthographicCamera discriminator
            // orthographic
            const object = this.object as OrthographicCamera;
            this._panLeft((deltaX * (object.right - object.left)) / object.zoom / element.clientWidth, object.matrix);
            this._panUp((deltaY * (object.top - object.bottom)) / object.zoom / element.clientHeight, object.matrix);
        } else {
            // camera neither orthographic nor perspective
            console.warn('WARNING: OrbitControls.js encountered an unknown camera type - pan disabled.');
            this.enablePan = false;
        }
    }

    _dollyOut(dollyScale: number) {
        //@ts-ignore
        if (this.object.isPerspectiveCamera || this.object.isOrthographicCamera) {
            this._scale /= dollyScale;
        } else {
            console.warn('WARNING: OrbitControls.js encountered an unknown camera type - dolly/zoom disabled.');
            this.enableZoom = false;
        }
    }

    _dollyIn(dollyScale: number) {
        //@ts-ignore
        if (this.object.isPerspectiveCamera || this.object.isOrthographicCamera) {
            this._scale *= dollyScale;
        } else {
            console.warn('WARNING: OrbitControls.js encountered an unknown camera type - dolly/zoom disabled.');
            this.enableZoom = false;
        }
    }

    _updateZoomParameters(x: number, y: number) {
        if (!this.zoomToCursor) {
            return;
        }

        this._performCursorZoom = true;

        const rect = this.domElement.getBoundingClientRect();
        const dx = x - rect.left;
        const dy = y - rect.top;

        const w = rect.width;
        const h = rect.height;

        this._mouse.x = (dx / w) * 2 - 1;
        this._mouse.y = -(dy / h) * 2 + 1;

        this._dollyDirection.set(this._mouse.x, this._mouse.y, 1).unproject(this.object).sub(this.object.position).normalize();
    }

    _clampDistance(dist: number) {
        return Math.max(this.minDistance, Math.min(this.maxDistance, dist));
    }

    _handleMouseDownRotate(event: MouseEvent) {
        this._rotateStart.set(event.clientX, event.clientY);
    }

    _handleMouseDownDolly(event: MouseEvent) {
        this._updateZoomParameters(event.clientX, event.clientX);
        this._dollyStart.set(event.clientX, event.clientY);
    }

    _handleMouseDownPan(event: MouseEvent) {
        this._panStart.set(event.clientX, event.clientY);
    }

    _handleMouseMoveRotate(event: MouseEvent) {
        this._rotateEnd.set(event.clientX, event.clientY);

        this._rotateDelta.subVectors(this._rotateEnd, this._rotateStart).multiplyScalar(this.rotateSpeed);

        const element = this.domElement;

        this._rotateLeft((_twoPI * this._rotateDelta.x) / element.clientHeight); // yes, height

        this._rotateUp((_twoPI * this._rotateDelta.y) / element.clientHeight);

        this._rotateStart.copy(this._rotateEnd);

        this.update();
    }

    _handleMouseMoveDolly(event: MouseEvent) {
        this._dollyEnd.set(event.clientX, event.clientY);

        this._dollyDelta.subVectors(this._dollyEnd, this._dollyStart);

        if (this._dollyDelta.y > 0) {
            this._dollyOut(this._getZoomScale(this._dollyDelta.y));
        } else if (this._dollyDelta.y < 0) {
            this._dollyIn(this._getZoomScale(this._dollyDelta.y));
        }

        this._dollyStart.copy(this._dollyEnd);

        this.update();
    }

    _handleMouseMovePan(event: MouseEvent) {
        this._panEnd.set(event.clientX, event.clientY);

        this._panDelta.subVectors(this._panEnd, this._panStart).multiplyScalar(this.panSpeed);

        this._pan(this._panDelta.x, this._panDelta.y);

        this._panStart.copy(this._panEnd);

        this.update();
    }

    _handleMouseWheel(event: { clientX: number; clientY: number; deltaY: number }) {
        this._updateZoomParameters(event.clientX, event.clientY);

        if (event.deltaY < 0) {
            this._dollyIn(this._getZoomScale(event.deltaY));
        } else if (event.deltaY > 0) {
            this._dollyOut(this._getZoomScale(event.deltaY));
        }

        this.update();
    }

    _handleKeyDown(event: KeyboardEvent) {
        let needsUpdate = false;

        switch (event.code) {
            case this.keys.UP:
                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                    if (this.enableRotate) {
                        this._rotateUp((_twoPI * this.keyRotateSpeed) / this.domElement.clientHeight);
                    }
                } else {
                    if (this.enablePan) {
                        this._pan(0, this.keyPanSpeed);
                    }
                }

                needsUpdate = true;
                break;

            case this.keys.BOTTOM:
                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                    if (this.enableRotate) {
                        this._rotateUp((-_twoPI * this.keyRotateSpeed) / this.domElement.clientHeight);
                    }
                } else {
                    if (this.enablePan) {
                        this._pan(0, -this.keyPanSpeed);
                    }
                }

                needsUpdate = true;
                break;

            case this.keys.LEFT:
                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                    if (this.enableRotate) {
                        this._rotateLeft((_twoPI * this.keyRotateSpeed) / this.domElement.clientHeight);
                    }
                } else {
                    if (this.enablePan) {
                        this._pan(this.keyPanSpeed, 0);
                    }
                }

                needsUpdate = true;
                break;

            case this.keys.RIGHT:
                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                    if (this.enableRotate) {
                        this._rotateLeft((-_twoPI * this.keyRotateSpeed) / this.domElement.clientHeight);
                    }
                } else {
                    if (this.enablePan) {
                        this._pan(-this.keyPanSpeed, 0);
                    }
                }

                needsUpdate = true;
                break;
        }

        if (needsUpdate) {
            // prevent the browser from scrolling on cursor keys
            event.preventDefault();

            this.update();
        }
    }

    _getTouchPageXY(event: MouseParam) {
        // Coordinates of the synthetic event (built in _onPointerUp case 1) are already transformed; return them directly to avoid a double transform
        if ((event as PointerParam)._isTransformed) {
            return { pageX: event.pageX, pageY: event.pageY };
        }
        return { pageX: event.pageX, pageY: event.pageY };
    }

    _handleTouchStartRotate(event: PointerParam) {
        const { pageX, pageY } = this._getTouchPageXY(event);
        if (this._pointers.length === 1) {
            this._rotateStart.set(pageX, pageY);
        } else {
            const position = this._getSecondPointerPosition(event);

            const x = 0.5 * (pageX + position.x);
            const y = 0.5 * (pageY + position.y);

            this._rotateStart.set(x, y);
        }
    }

    _handleTouchStartPan(event: PointerParam) {
        const { pageX, pageY } = this._getTouchPageXY(event);
        if (this._pointers.length === 1) {
            this._panStart.set(pageX, pageY);
        } else {
            const position = this._getSecondPointerPosition(event);

            const x = 0.5 * (pageX + position.x);
            const y = 0.5 * (pageY + position.y);

            this._panStart.set(x, y);
        }
    }

    _handleTouchStartDolly(event: PointerParam) {
        const { pageX, pageY } = this._getTouchPageXY(event);
        const position = this._getSecondPointerPosition(event);

        const dx = pageX - position.x;
        const dy = pageY - position.y;

        const distance = Math.sqrt(dx * dx + dy * dy);

        this._dollyStart.set(0, distance);
    }

    _handleTouchStartDollyPan(event: PointerParam) {
        if (this.enableZoom) this._handleTouchStartDolly(event);

        if (this.enablePan) this._handleTouchStartPan(event);
    }

    _handleTouchStartDollyRotate(event: PointerParam) {
        if (this.enableZoom) this._handleTouchStartDolly(event);

        if (this.enableRotate) this._handleTouchStartRotate(event);
    }

    // TODO: rotation issue when zoomed to the threshold
    _handleTouchMoveRotate(event: PointerParam) {
        const { pageX, pageY } = this._getTouchPageXY(event);
        if (this._pointers.length == 1) {
            this._rotateEnd.set(pageX, pageY);
        } else {
            const position = this._getSecondPointerPosition(event);
            const x = 0.5 * (pageX + position.x);
            const y = 0.5 * (pageY + position.y);
            this._rotateEnd.set(x, y);
        }

        this._rotateDelta.subVectors(this._rotateEnd, this._rotateStart).multiplyScalar(this.rotateSpeed);

        this._rotateLeft((_twoPI * this._rotateDelta.x) / this.clientHeight); // yes, height

        this._rotateUp((_twoPI * this._rotateDelta.y) / this.clientHeight);

        this._rotateStart.copy(this._rotateEnd);
    }

    _handleTouchMovePan(event: PointerParam) {
        const { pageX, pageY } = this._getTouchPageXY(event);
        if (this._pointers.length === 1) {
            this._panEnd.set(pageX, pageY);
        } else {
            const position = this._getSecondPointerPosition(event);

            const x = 0.5 * (pageX + position.x);
            const y = 0.5 * (pageY + position.y);

            this._panEnd.set(x, y);
        }

        this._panDelta.subVectors(this._panEnd, this._panStart).multiplyScalar(this.panSpeed);

        this._pan(this._panDelta.x, this._panDelta.y);

        this._panStart.copy(this._panEnd);
    }

    _handleTouchMoveDolly(event: PointerParam) {
        const { pageX, pageY } = this._getTouchPageXY(event);
        const position = this._getSecondPointerPosition(event);

        const dx = pageX - position.x;
        const dy = pageY - position.y;

        const distance = Math.sqrt(dx * dx + dy * dy);

        this._dollyEnd.set(0, distance);

        this._dollyDelta.set(0, Math.pow(this._dollyEnd.y / this._dollyStart.y, this.zoomSpeed));

        this._dollyOut(this._dollyDelta.y);

        this._dollyStart.copy(this._dollyEnd);

        const centerX = (pageX + position.x) * 0.5;
        const centerY = (pageY + position.y) * 0.5;

        this._updateZoomParameters(centerX, centerY);
    }

    _handleTouchMoveDollyPan(event: PointerParam) {
        if (this.enableZoom) this._handleTouchMoveDolly(event);

        if (this.enablePan) this._handleTouchMovePan(event);
    }

    _handleTouchMoveDollyRotate(event: PointerParam) {
        if (this.enableZoom) this._handleTouchMoveDolly(event);

        if (this.enableRotate) this._handleTouchMoveRotate(event);
    }

    // pointers

    _addPointer(event: PointerParam) {
        this._pointers.push(event.pointerId);
    }

    _removePointer(event: PointerParam) {
        delete this._pointerPositions[event.pointerId];

        for (let i = 0; i < this._pointers.length; i++) {
            if (this._pointers[i] == event.pointerId) {
                this._pointers.splice(i, 1);
                return;
            }
        }
    }

    _isTrackingPointer(event: PointerParam) {
        for (let i = 0; i < this._pointers.length; i++) {
            if (this._pointers[i] == event.pointerId) return true;
        }

        return false;
    }

    _trackPointer(event: PointerParam) {
        const { pageX, pageY } = this._getTouchPageXY(event);
        let position = this._pointerPositions[event.pointerId];

        if (position === undefined) {
            position = new Vector2();
            this._pointerPositions[event.pointerId] = position;
        }

        position.set(pageX, pageY);
    }

    _getSecondPointerPosition(event: PointerParam) {
        const pointerId = event.pointerId === this._pointers[0] ? this._pointers[1] : this._pointers[0];

        return this._pointerPositions[pointerId];
    }

    _customWheelEvent(event: WheelEvent) {
        const mode = event.deltaMode;

        // minimal wheel event altered to meet delta-zoom demand
        const newEvent = {
            clientX: event.clientX,
            clientY: event.clientY,
            deltaY: event.deltaY
        };

        switch (mode) {
            case 1: // LINE_MODE
                newEvent.deltaY *= 16;
                break;

            case 2: // PAGE_MODE
                newEvent.deltaY *= 100;
                break;
        }

        // detect if event was triggered by pinching
        if (event.ctrlKey && !this._controlActive) {
            newEvent.deltaY *= 10;
        }

        return newEvent;
    }
}

export { OrbitControls };
